"""Report definitions. Every report is built from real records and filtered by the caller's permissions."""
from __future__ import annotations

from datetime import date, timedelta

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (Attendance, Client, Drawing, DrawingRevision, FileTransfer, LeavePolicy, LeaveRequest, Project,
                      SiteIssue, Task, TaskAssignee, TimeEntry, Transmittal, TransferRecipient)
from ..security.auth import Principal
from ..services.access import visible_project_ids
from ..services.common import office_today, user_label

REPORTS = {
    "project_progress": ("Project progress", "reports.view"),
    "employee_workload": ("Employee workload", "reports.view"),
    "employee_assignments": ("Employee assignments", "reports.view"),
    "upcoming_deadlines": ("Upcoming deadlines", None),
    "overdue_tasks": ("Overdue tasks", None),
    "attendance": ("Attendance", "attendance.view_all"),
    "leave": ("Leave", "leave.approve"),
    "timesheets": ("Timesheets", "timesheets.approve"),
    "project_hours": ("Project-wise recorded hours", "reports.view"),
    "drawing_register": ("Drawing register", None),
    "issued_documents": ("Issued documents", None),
    "transmittals": ("File transmittals", None),
    "site_issues": ("Site issues", None),
    "client_followups": ("Client follow-ups", "clients.view"),
}


def available(p: Principal) -> list[dict]:
    return [{"key": k, "title": t} for k, (t, perm) in REPORTS.items() if perm is None or p.has(perm)]


def _pfilter(q, col, vis):
    return q if vis is None else q.where(col.in_(vis or {-1}))


def build(db: Session, p: Principal, key: str, start: date | None, end: date | None,
          project_id: int | None) -> tuple[str, list[str], list[list]]:
    if key not in REPORTS:
        raise HTTPException(404, "Unknown report")
    title, perm = REPORTS[key]
    if perm and not p.has(perm):
        raise HTTPException(403, "Not permitted")
    today = office_today(db)
    start = start or (today - timedelta(days=30))
    end = end or (today + timedelta(days=30))
    vis = visible_project_ids(db, p)
    if project_id:
        if vis is not None and project_id not in vis:
            raise HTTPException(404, "Project not found")
        vis = {project_id}

    if key == "project_progress":
        rows = []
        for pr in db.execute(_pfilter(select(Project), Project.id, vis).order_by(Project.code)).scalars():
            tot = db.execute(select(func.count(Task.id)).where(Task.project_id == pr.id, Task.status != "cancelled")).scalar()
            done = db.execute(select(func.count(Task.id)).where(Task.project_id == pr.id, Task.status.in_(["approved", "completed"]))).scalar()
            od = db.execute(select(func.count(Task.id)).where(Task.project_id == pr.id, Task.deadline < today,
                                                             Task.status.in_(["todo", "in_progress", "blocked", "submitted", "revision_required"]))).scalar()
            rows.append([pr.code, pr.name, pr.status, pr.current_phase, f"{pr.progress}%", f"{done}/{tot}", od,
                         pr.target_date or "", user_label(db, pr.manager_id)])
        return title, ["Code", "Project", "Status", "Phase", "Progress", "Tasks done", "Overdue", "Target", "Manager"], rows
    if key == "employee_workload":
        from ..api.overview import workload_rows

        rows = [[r["user"]["name"], ", ".join(r["projects"]), r["active_tasks"], r["estimated_remaining_hours"],
                 r["upcoming_deadlines"], r["overdue"], r["capacity_hours"], f"{r['load_pct']}%"]
                for r in workload_rows(db, project_id=project_id, until=end)]
        return title, ["Employee", "Projects", "Active tasks", "Est. remaining h", "Upcoming", "Overdue", "Capacity h", "Load"], rows
    if key in {"employee_assignments", "upcoming_deadlines", "overdue_tasks"}:
        q = _pfilter(select(Task), Task.project_id, vis)
        if key == "upcoming_deadlines":
            q = q.where(Task.deadline.between(today, end), Task.status.notin_(["completed", "approved", "cancelled"]))
        elif key == "overdue_tasks":
            q = q.where(Task.deadline < today, Task.status.notin_(["completed", "approved", "cancelled"]))
        else:
            q = q.where(Task.status.notin_(["completed", "approved", "cancelled"]))
        if not (p.has("reports.view") or p.has("tasks.manage_all")):
            q = q.where(Task.id.in_(select(TaskAssignee.task_id).where(TaskAssignee.user_id == p.id, TaskAssignee.active.is_(True))))
        rows = []
        for t in db.execute(q.order_by(Task.deadline)).scalars():
            pr = db.get(Project, t.project_id)
            rows.append([pr.code if pr else "", t.title, ", ".join(user_label(db, a.user_id) for a in t.assignees if a.active),
                         t.status, t.priority, t.deadline or "", t.estimated_hours])
        return title, ["Project", "Task", "Assignees", "Status", "Priority", "Deadline", "Est. h"], rows
    if key == "attendance":
        rows = [[user_label(db, a.user_id), a.work_date, a.mode,
                 a.check_in.strftime("%H:%M") + "Z" if a.check_in else "", a.check_out.strftime("%H:%M") + "Z" if a.check_out else "",
                 round((a.check_out - a.check_in).total_seconds() / 3600, 2) if a.check_in and a.check_out else ""]
                for a in db.execute(select(Attendance).where(Attendance.work_date.between(start, end)).order_by(Attendance.work_date)).scalars()]
        return title, ["Employee", "Date", "Mode", "In (UTC)", "Out (UTC)", "Hours"], rows
    if key == "leave":
        rows = []
        for lr in db.execute(select(LeaveRequest).where(LeaveRequest.start_date <= end, LeaveRequest.end_date >= start)
                             .order_by(LeaveRequest.start_date)).scalars():
            pol = db.get(LeavePolicy, lr.policy_id)
            rows.append([user_label(db, lr.user_id), pol.category if pol else "", lr.start_date, lr.end_date, lr.days, lr.status,
                         user_label(db, lr.decided_by)])
        return title, ["Employee", "Category", "From", "To", "Days", "Status", "Decided by"], rows
    if key in {"timesheets", "project_hours"}:
        q = _pfilter(select(TimeEntry).where(TimeEntry.work_date.between(start, end)), TimeEntry.project_id, vis)
        if key == "timesheets":
            rows = []
            for e in db.execute(q.order_by(TimeEntry.work_date)).scalars():
                pr = db.get(Project, e.project_id) if e.project_id else None
                rows.append([user_label(db, e.user_id), e.work_date, pr.code if pr else "-", e.hours,
                             "Billable" if e.billable else "Non-billable", e.status, e.notes[:60]])
            return title, ["Employee", "Date", "Project", "Hours", "Type", "Status", "Notes"], rows
        agg = db.execute(select(TimeEntry.project_id, TimeEntry.billable, func.sum(TimeEntry.hours)).where(
            TimeEntry.work_date.between(start, end)).group_by(TimeEntry.project_id, TimeEntry.billable)).all()
        by: dict = {}
        for pid, bill, h in agg:
            if vis is not None and pid not in vis:
                continue
            by.setdefault(pid, [0, 0])[0 if bill else 1] += h or 0
        rows = []
        for pid, (b, nb) in by.items():
            pr = db.get(Project, pid) if pid else None
            rows.append([pr.code if pr else "(no project)", pr.name if pr else "", round(b, 2), round(nb, 2), round(b + nb, 2)])
        return title, ["Code", "Project", "Billable h", "Non-billable h", "Total h"], rows
    if key in {"drawing_register", "issued_documents"}:
        if key == "drawing_register":
            rows = [[db.get(Project, d.project_id).code, d.drawing_number, d.title, d.discipline, d.current_revision, d.status,
                     d.issue_date or "", user_label(db, d.prepared_by), user_label(db, d.approved_by)]
                    for d in db.execute(_pfilter(select(Drawing), Drawing.project_id, vis).order_by(Drawing.drawing_number)).scalars()]
            return title, ["Project", "Number", "Title", "Discipline", "Rev", "Status", "Issued", "Prepared", "Approved"], rows
        q = select(DrawingRevision, Drawing).join(Drawing, Drawing.id == DrawingRevision.drawing_id).where(DrawingRevision.status == "issued")
        q = _pfilter(q, Drawing.project_id, vis)
        rows = [[d.drawing_number, d.title, r.revision, r.issue_purpose, r.at.date(), r.sha256[:16], user_label(db, r.user_id)]
                for r, d in db.execute(q.order_by(DrawingRevision.at.desc())).all()]
        return title, ["Number", "Title", "Rev", "Purpose", "Issued", "SHA-256 (16)", "By"], rows
    if key == "transmittals":
        rows = [[t.number, db.get(Project, t.project_id).code, t.subject, t.organization, t.purpose, t.status, t.issue_date or "",
                 t.delivery_method] for t in db.execute(_pfilter(select(Transmittal), Transmittal.project_id, vis)
                                                        .order_by(Transmittal.id.desc())).scalars()]
        return title, ["Number", "Project", "Subject", "To", "Purpose", "Status", "Date", "Delivery"], rows
    if key == "site_issues":
        rows = [[db.get(Project, i.project_id).code, i.category, i.description[:80], user_label(db, i.responsible_id),
                 i.follow_up_date or "", i.status] for i in db.execute(_pfilter(select(SiteIssue), SiteIssue.project_id, vis)).scalars()]
        return title, ["Project", "Category", "Issue", "Responsible", "Follow-up", "Status"], rows
    if key == "client_followups":
        rows = [[c.client_code, c.name, c.contact_person, c.status, c.follow_up_date or ""]
                for c in db.execute(select(Client).where(Client.follow_up_date.is_not(None)).order_by(Client.follow_up_date)).scalars()]
        return title, ["Code", "Client", "Contact", "Status", "Follow-up"], rows
    raise HTTPException(404, "Unknown report")
