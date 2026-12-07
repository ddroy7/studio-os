"""Dashboards, workload, calendar, global search, notifications, approvals inbox, activity log."""
from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import func, or_, select

from ..models import (AccessRequest, Attendance, AttendanceCorrection, AuditLog, Drawing, Employee, FileRecord,
                      FileTransfer, Holiday, LeavePolicy, LeaveRequest, Meeting, MeetingAttendee, Notification, Project,
                      ProjectMember, SiteReport, Task, TaskAssignee, TimeEntry, Transmittal, TransferRecipient, User, utcnow)
from ..services import search as sx
from ..services.access import FileAccess, visible_project_ids
from ..services.common import get_setting, office_today
from .deps import Depends, HTTPException, Principal, Session, current_principal, get_db, require, row_dict, user_brief, user_label

router = APIRouter(prefix="/api", tags=["overview"])
OPEN = ["todo", "in_progress", "blocked", "submitted", "revision_required"]


def workload_rows(db: Session, project_id: int | None = None, user_id: int | None = None, status: str = "",
                  until: date | None = None) -> list[dict]:
    """Planning data only: estimated vs recorded hours against configured capacity. Not a performance score."""
    today = office_today(db)
    horizon = until or (today + timedelta(days=14))
    rows = []
    users = db.execute(select(User).where(User.is_active.is_(True))).scalars()
    for u in users:
        if user_id and u.id != user_id:
            continue
        e = u.employee
        q = (select(Task).join(TaskAssignee, TaskAssignee.task_id == Task.id)
             .where(TaskAssignee.user_id == u.id, TaskAssignee.active.is_(True)))
        q = q.where(Task.status.in_(status.split(","))) if status else q.where(Task.status.in_(OPEN))
        if project_id:
            q = q.where(Task.project_id == project_id)
        tasks = list(db.execute(q).scalars())
        remaining = 0.0
        for t in tasks:
            logged = db.execute(select(func.coalesce(func.sum(TimeEntry.hours), 0)).where(TimeEntry.task_id == t.id,
                                                                                          TimeEntry.user_id == u.id)).scalar()
            remaining += max(0.0, (t.estimated_hours or 0) - logged)
        projects = db.execute(select(Project.code).join(ProjectMember, ProjectMember.project_id == Project.id)
                              .where(ProjectMember.user_id == u.id, Project.status.in_(["active", "proposal", "inquiry"]))).scalars().all()
        cap = (e.weekly_capacity_hours if e else 40) or 40
        weeks = max(1.0, (horizon - today).days / 7)
        rows.append({"user": user_brief(db, u.id), "projects": list(projects), "active_tasks": len(tasks),
                     "department": (e.department.name if e and getattr(e, "department", None) else ""),
                     "estimated_remaining_hours": round(remaining, 1),
                     "upcoming_deadlines": sum(1 for t in tasks if t.deadline and today <= t.deadline <= horizon),
                     "overdue": sum(1 for t in tasks if t.deadline and t.deadline < today),
                     "capacity_hours": round(cap * weeks, 1),
                     "load_pct": round(100 * remaining / (cap * weeks), 0) if cap else None})
    rows.sort(key=lambda r: -(r["load_pct"] or 0))
    return rows


def department_workload(rows: list[dict]) -> list[dict]:
    """Planning totals per department (sum of the per-person planning rows). Not a performance measure."""
    agg: dict[str, dict] = {}
    for r in rows:
        name = r.get("department")
        if not name:
            continue
        a = agg.setdefault(name, {"department": name, "people": 0, "active_tasks": 0, "overdue": 0, "upcoming_deadlines": 0,
                                  "estimated_remaining_hours": 0.0, "capacity_hours": 0.0})
        a["people"] += 1
        for k in ("active_tasks", "overdue", "upcoming_deadlines"):
            a[k] += r.get(k) or 0
        a["estimated_remaining_hours"] += r.get("estimated_remaining_hours") or 0
        a["capacity_hours"] += r.get("capacity_hours") or 0
    out = []
    for a in agg.values():
        a["estimated_remaining_hours"] = round(a["estimated_remaining_hours"], 1)
        a["load_pct"] = round(100 * a["estimated_remaining_hours"] / a["capacity_hours"]) if a["capacity_hours"] else None
        out.append(a)
    out.sort(key=lambda a: -(a["load_pct"] or 0))
    return out


@router.get("/dashboard/admin")
def admin_dashboard(project_id: int | None = None, p: Principal = Depends(require("reports.view")), db: Session = Depends(get_db)):
    today = office_today(db)
    now = utcnow()
    emp_total = db.execute(select(func.count(Employee.id))).scalar()
    emp_active = db.execute(select(func.count(Employee.id)).where(Employee.status == "active")).scalar()
    present = db.execute(select(func.count(Attendance.id)).where(Attendance.work_date == today, Attendance.check_in.is_not(None))).scalar()
    on_leave = db.execute(select(func.count(LeaveRequest.id)).where(LeaveRequest.status == "approved",
                                                                    LeaveRequest.start_date <= today, LeaveRequest.end_date >= today)).scalar()
    vis = visible_project_ids(db, p)
    pq = select(Project.status, func.count(Project.id))
    if vis is not None:
        pq = pq.where(Project.id.in_(vis or {-1}))
    by_status = dict(db.execute(pq.group_by(Project.status)).all())
    tq = select(func.count(Task.id))
    if vis is not None:
        tq = tq.where(Task.project_id.in_(vis or {-1}))
    if project_id:
        tq = tq.where(Task.project_id == project_id)
    overdue = db.execute(tq.where(Task.status.in_(OPEN), Task.deadline < today)).scalar()
    awaiting = db.execute(tq.where(Task.status == "submitted")).scalar()
    upcoming_q = select(Task).where(Task.status.in_(OPEN), Task.deadline.between(today, today + timedelta(days=7)))
    if vis is not None:
        upcoming_q = upcoming_q.where(Task.project_id.in_(vis or {-1}))
    if project_id:
        upcoming_q = upcoming_q.where(Task.project_id == project_id)
    upcoming = [{"id": t.id, "title": t.title, "deadline": t.deadline.isoformat(), "project_id": t.project_id,
                 "assignees": [user_label(db, a.user_id) for a in t.assignees if a.active]}
                for t in db.execute(upcoming_q.order_by(Task.deadline).limit(10)).scalars()]
    pending_leave = db.execute(select(func.count(LeaveRequest.id)).where(LeaveRequest.status == "pending")).scalar()
    unack = db.execute(select(func.count(TransferRecipient.id)).join(FileTransfer, FileTransfer.id == TransferRecipient.transfer_id)
                       .where(FileTransfer.status == "sent", FileTransfer.ack_required.is_(True),
                              TransferRecipient.acknowledged_at.is_(None), TransferRecipient.kind == "to")).scalar()
    pending_drawings = db.execute(select(func.count(Drawing.id)).where(Drawing.status == "under_review")).scalar()
    pending_transmittals = db.execute(select(func.count(Transmittal.id)).where(Transmittal.status == "pending_approval")).scalar()
    fa_dash = FileAccess(db, p)
    recent_files = []
    for f in db.execute(select(FileRecord).where(FileRecord.is_dir.is_(False), FileRecord.status != "missing")
                        .order_by(FileRecord.last_seen_at.desc(), FileRecord.modified_fs.desc()).limit(300)).scalars():
        if fa_dash.can(f, "view"):  # never list file names the viewer is not allowed to see
            recent_files.append({"id": f.id, "name": f.name, "change": f.last_change,
                                 "at": (f.modified_fs or f.discovered_at).isoformat() + "Z", "project_id": f.project_id})
            if len(recent_files) == 10:
                break
    meetings = db.execute(select(Meeting).where(Meeting.starts_at >= now, Meeting.starts_at <= now + timedelta(days=14))
                          .order_by(Meeting.starts_at)).scalars().all()
    projq = select(Project).where(Project.status.in_(["active", "on_hold", "proposal"]))
    if vis is not None:
        projq = projq.where(Project.id.in_(vis or {-1}))
    progress = []
    for pr in db.execute(projq.order_by(Project.target_date.is_(None), Project.target_date)).scalars():
        total = db.execute(select(func.count(Task.id)).where(Task.project_id == pr.id, Task.status != "cancelled")).scalar()
        done = db.execute(select(func.count(Task.id)).where(Task.project_id == pr.id, Task.status.in_(["completed", "approved"]))).scalar()
        progress.append({"id": pr.id, "code": pr.code, "name": pr.name, "status": pr.status, "progress": pr.progress,
                         "cover_url": f"/api/projects/{pr.id}/cover?v={pr.cover_image}" if pr.cover_image else "", "location": pr.location,
                         "tasks_total": total, "tasks_done": done, "phase": pr.current_phase,
                         "target_date": pr.target_date.isoformat() if pr.target_date else None})
    wl = workload_rows(db, project_id=project_id)
    return {
        "today": today.isoformat(),
        "counts": {"employees_total": emp_total, "employees_active": emp_active, "present_today": present,
                   "on_leave_today": on_leave, "projects_active": by_status.get("active", 0),
                   "projects_completed": by_status.get("completed", 0), "projects_on_hold": by_status.get("on_hold", 0),
                   "overdue_tasks": overdue, "awaiting_review": awaiting, "pending_leave": pending_leave,
                   "unacknowledged_transfers": unack, "pending_drawing_approvals": pending_drawings + pending_transmittals},
        "upcoming_deadlines": upcoming,
        "recent_files": recent_files,
        "client_meetings": [{"id": m.id, "title": m.title, "starts_at": m.starts_at.isoformat() + "Z"} for m in meetings if m.kind == "client"][:6],
        "site_visits": [{"id": m.id, "title": m.title, "starts_at": m.starts_at.isoformat() + "Z"} for m in meetings if m.kind == "site_visit"][:6],
        "project_progress": progress,
        "workload": wl,
        "department_workload": department_workload(wl),
    }


@router.get("/dashboard/workload")
def workload(project_id: int | None = None, user_id: int | None = None, status: str = "", until: date | None = None,
             p: Principal = Depends(require("reports.view")), db: Session = Depends(get_db)):
    return workload_rows(db, project_id, user_id, status, until)


@router.get("/dashboard/me")
def my_dashboard(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    today = office_today(db)
    from .tasks import my_tasks

    tasks = my_tasks(p, db)
    att = db.execute(select(Attendance).where(Attendance.user_id == p.id, Attendance.work_date == today)).scalar_one_or_none()
    vis_ids = set(db.execute(select(ProjectMember.project_id).where(ProjectMember.user_id == p.id)).scalars())
    projects = [{"id": pr.id, "code": pr.code, "name": pr.name, "status": pr.status, "phase": pr.current_phase,
                 "progress": pr.progress} for pr in db.execute(select(Project).where(Project.id.in_(vis_ids or {-1}),
                                                                                       Project.status.notin_(["archived", "cancelled"]))).scalars()]
    incoming = db.execute(select(FileTransfer, TransferRecipient).join(TransferRecipient, TransferRecipient.transfer_id == FileTransfer.id)
                          .where(TransferRecipient.user_id == p.id, FileTransfer.status == "sent", TransferRecipient.archived.is_(False))
                          .order_by(FileTransfer.sent_at.desc()).limit(8)).all()
    from .chat import unread_total

    now = utcnow()
    mids = select(MeetingAttendee.meeting_id).where(MeetingAttendee.user_id == p.id)
    meetings = db.execute(select(Meeting).where(Meeting.id.in_(mids), Meeting.starts_at >= now).order_by(Meeting.starts_at).limit(6)).scalars()
    fa = FileAccess(db, p)
    recent_files = []
    if fa.task_file_ids:
        for f in db.execute(select(FileRecord).where(FileRecord.id.in_(fa.task_file_ids)).order_by(FileRecord.modified_fs.desc()).limit(8)).scalars():
            recent_files.append({"id": f.id, "name": f.name, "category": f.category, "revision": f.detected_revision})
    from .hr import balances

    week_start = today - timedelta(days=today.weekday())
    week_hours = db.execute(select(func.coalesce(func.sum(TimeEntry.hours), 0)).where(
        TimeEntry.user_id == p.id, TimeEntry.work_date.between(week_start, week_start + timedelta(days=6)))).scalar()
    return {
        "today": today.isoformat(),
        "tasks": tasks,
        "projects": projects,
        "attendance": row_dict(att) if att else None,
        "incoming_transfers": [{"id": t.id, "subject": t.subject, "from": user_label(db, t.sender_id), "purpose": t.purpose,
                                "acknowledged": r.acknowledged_at is not None, "ack_required": t.ack_required,
                                "sent_at": t.sent_at.isoformat() + "Z" if t.sent_at else None} for t, r in incoming],
        "unread_messages": unread_total(p, db)["unread"],
        "meetings": [{"id": m.id, "title": m.title, "starts_at": m.starts_at.isoformat() + "Z", "kind": m.kind} for m in meetings],
        "recent_files": recent_files,
        "timesheet_week": {"week_start": week_start.isoformat(), "hours": week_hours},
        "leave_balance": balances(db, p.id, today.year),
    }


# ---------------------------------------------------------------- calendar
@router.get("/calendar")
def calendar(start: date, end: date, project_id: int | None = None, p: Principal = Depends(current_principal),
             db: Session = Depends(get_db)):
    if (end - start).days > 120:
        raise HTTPException(422, "Range too large")
    vis = visible_project_ids(db, p)
    events = []

    def pv(pid):
        return (vis is None or pid in vis) and (not project_id or pid == project_id)

    from .tasks import _visible_task_query

    for t in db.execute(_visible_task_query(db, p).where(Task.deadline.between(start, end), Task.status != "cancelled")).scalars():
        if project_id and t.project_id != project_id:
            continue
        events.append({"type": "task", "id": t.id, "title": t.title, "date": t.deadline.isoformat(), "status": t.status,
                       "link": f"/tasks/{t.id}"})
    for pr in db.execute(select(Project).where(Project.target_date.between(start, end))).scalars():
        if pv(pr.id):
            events.append({"type": "project_deadline", "id": pr.id, "title": f"{pr.code} target completion",
                           "date": pr.target_date.isoformat(), "link": f"/projects/{pr.id}"})
    from ..models import ProjectMilestone

    for ms in db.execute(select(ProjectMilestone).where(ProjectMilestone.due_date.between(start, end))).scalars():
        if pv(ms.project_id):
            events.append({"type": "submission" if ms.kind == "submission" else "milestone", "id": ms.id, "title": ms.title,
                           "date": ms.due_date.isoformat(), "link": f"/projects/{ms.project_id}?tab=timeline"})
    s_dt, e_dt = datetime.combine(start, datetime.min.time()) - timedelta(hours=6), datetime.combine(end, datetime.max.time())
    from .ops import _can_see_meeting

    for m in db.execute(select(Meeting).where(Meeting.starts_at.between(s_dt, e_dt))).scalars():
        if (not project_id or m.project_id == project_id) and _can_see_meeting(db, p, m):
            events.append({"type": m.kind if m.kind in {"client", "site_visit", "review", "submission"} else "meeting",
                           "id": m.id, "title": m.title, "start": m.starts_at.isoformat() + "Z",
                           "end": m.ends_at.isoformat() + "Z" if m.ends_at else None, "link": f"/calendar?meeting={m.id}"})
    lq = select(LeaveRequest).where(LeaveRequest.status == "approved", LeaveRequest.start_date <= end, LeaveRequest.end_date >= start)
    for lr in db.execute(lq).scalars():
        # colleagues see "on leave" only; category & reason stay private
        events.append({"type": "leave", "id": lr.id, "title": f"{user_label(db, lr.user_id)} — on leave",
                       "date": lr.start_date.isoformat(), "end_date": lr.end_date.isoformat()})
    for h in db.execute(select(Holiday).where(Holiday.day.between(start, end))).scalars():
        events.append({"type": "holiday", "id": h.id, "title": h.name, "date": h.day.isoformat()})
    for sr in db.execute(select(SiteReport).where(SiteReport.visit_date.between(start, end))).scalars():
        if pv(sr.project_id):
            events.append({"type": "site_visit", "id": sr.id, "title": "Site visit report", "date": sr.visit_date.isoformat(),
                           "link": f"/projects/{sr.project_id}?tab=site"})
    return events


# ---------------------------------------------------------------- search / notifications
@router.get("/search")
def global_search(q: str, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    return sx.search(db, p, q)


@router.get("/notifications")
def notifications(unread_only: bool = False, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(Notification).where(Notification.user_id == p.id).order_by(Notification.created_at.desc()).limit(100)
    if unread_only:
        q = q.where(Notification.read_at.is_(None))
    rows = [row_dict(n) for n in db.execute(q).scalars()]
    unread = db.execute(select(func.count(Notification.id)).where(Notification.user_id == p.id, Notification.read_at.is_(None))).scalar()
    return {"items": rows, "unread": unread}


class ReadIn(BaseModel):
    ids: list[int] = []


@router.post("/notifications/read")
def mark_notifications(body: ReadIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = db.query(Notification).filter(Notification.user_id == p.id, Notification.read_at.is_(None))
    if body.ids:
        q = q.filter(Notification.id.in_(body.ids))
    n = q.update({Notification.read_at: utcnow()}, synchronize_session=False)
    db.commit()
    return {"updated": n}


# ---------------------------------------------------------------- approvals inbox
@router.get("/approvals")
def approvals(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    from .files import pending_requests
    from .tasks import _approvable_projects

    out: dict = {}
    if p.has("leave.approve"):
        out["leave"] = [{**row_dict(lr), "user": user_brief(db, lr.user_id),
                         "category": (db.get(LeavePolicy, lr.policy_id).category if lr.policy_id else "")}
                        for lr in db.execute(select(LeaveRequest).where(LeaveRequest.status == "pending", LeaveRequest.user_id != p.id)).scalars()]
        out["attendance_corrections"] = [{**row_dict(c), "user": user_brief(db, c.user_id)} for c in db.execute(
            select(AttendanceCorrection).where(AttendanceCorrection.status == "pending", AttendanceCorrection.user_id != p.id)).scalars()]
    pids = _approvable_projects(db, p)
    reviews = db.execute(select(Task).where(Task.status == "submitted", or_(Task.reviewer_id == p.id, Task.project_id.in_(pids or [-1])))).scalars()
    from ..services.access import active_assignee_ids

    out["task_reviews"] = [{"id": t.id, "title": t.title, "project_id": t.project_id,
                            "assignees": [user_label(db, u) for u in active_assignee_ids(db, t.id)]}
                           for t in reviews if p.id not in active_assignee_ids(db, t.id)]
    tq = select(TimeEntry).where(TimeEntry.status == "submitted", TimeEntry.user_id != p.id)
    if not p.has("timesheets.approve"):
        tq = tq.where(TimeEntry.project_id.in_(pids or [-1]))
    out["timesheets"] = [{**row_dict(e), "user": user_brief(db, e.user_id)} for e in db.execute(tq).scalars()]
    if p.has("transmittals.approve"):
        out["transmittals"] = [{"id": t.id, "number": t.number, "subject": t.subject, "project_id": t.project_id}
                               for t in db.execute(select(Transmittal).where(Transmittal.status == "pending_approval")).scalars()]
    out["drawings"] = [{"id": d.id, "number": d.drawing_number, "title": d.title, "project_id": d.project_id}
                       for d in db.execute(select(Drawing).where(Drawing.status == "under_review", Drawing.project_id.in_(pids or [-1]))).scalars()]
    out["file_access"] = pending_requests(p, db)
    return out


@router.get("/nav/counts")
def nav_counts(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Sidebar counters for the signed-in user only. Reuses the same permission-scoped queries as the
    My Tasks, Approvals, Transfers and Messenger pages, so a counter never reveals anything the page would not."""
    from .chat import unread_total

    mine_ids = select(TaskAssignee.task_id).where(TaskAssignee.user_id == p.id, TaskAssignee.active.is_(True))
    my_open = db.execute(select(func.count(Task.id)).where(Task.id.in_(mine_ids),
                                                          Task.status.in_(["todo", "in_progress", "blocked", "revision_required"]))).scalar() or 0
    appr = approvals(p, db)
    # Timesheet entries are grouped per person on the Approvals page, so count people, not entries.
    pending_approvals = sum(len(v) for k, v in appr.items() if isinstance(v, list) and k != "timesheets")
    pending_approvals += len({e["user_id"] for e in appr.get("timesheets", [])})
    rq = select(TransferRecipient.transfer_id).where(TransferRecipient.user_id == p.id, TransferRecipient.acknowledged_at.is_(None),
                                                     TransferRecipient.archived.is_(False))
    transfers = db.execute(select(func.count(FileTransfer.id)).where(FileTransfer.id.in_(rq), FileTransfer.status == "sent",
                                                                     FileTransfer.ack_required.is_(True))).scalar() or 0
    return {"my_tasks": my_open, "approvals": pending_approvals, "transfers": transfers,
            "messenger": unread_total(p, db)["unread"]}


# ---------------------------------------------------------------- activity log
@router.get("/audit")
def audit_log(q: str = "", action: str = "", user_id: int | None = None, entity_type: str = "",
              date_from: date | None = None, date_to: date | None = None, offset: int = 0, limit: int = 200,
              p: Principal = Depends(require("audit.view")), db: Session = Depends(get_db)):
    query = select(AuditLog).order_by(AuditLog.at.desc()).offset(max(offset, 0)).limit(min(limit, 1000))
    if entity_type:
        query = query.where(AuditLog.entity_type == entity_type)
    if date_from:
        query = query.where(AuditLog.at >= datetime.combine(date_from, datetime.min.time()))
    if date_to:
        query = query.where(AuditLog.at < datetime.combine(date_to, datetime.min.time()) + timedelta(days=1))
    if q:
        query = query.where(AuditLog.summary.ilike(f"%{q}%"))
    if action:
        query = query.where(AuditLog.action.like(f"{action}%"))
    if user_id:
        query = query.where(AuditLog.user_id == user_id)
    return [{**row_dict(a), "user": user_label(db, a.user_id)} for a in db.execute(query).scalars()]
