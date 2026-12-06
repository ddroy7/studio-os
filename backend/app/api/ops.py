"""Clients, consultants/contractors, meetings, site reports & issues, RFIs, BOQ / materials."""
from __future__ import annotations

import csv
import io
from datetime import date, datetime

from fastapi import APIRouter, File, UploadFile
from fastapi.responses import Response
from sqlalchemy import func, or_, select

from ..models import (RFI, Client, ClientContact, ClientInteraction, Consultant, Material, Meeting, MeetingAttendee, Project,
                      ProjectConsultant, SiteIssue, SiteReport, SupplierQuotation, Task, TaskAssignee, User, utcnow)
from ..services import search as sx
from ..services.access import (can_assign_tasks, can_manage_project, ensure_project_view, project_role,
                               visible_project_ids)
from ..services.common import CONSULTANT_CATEGORIES, SITE_ISSUE_CATEGORIES, to_utc_naive
from .deps import (Depends, HTTPException, In, Principal, Session, apply, audit, current_principal, get_db, get_or_404,
                   notify, require, require_any, row_dict, user_brief, user_label)

router = APIRouter(prefix="/api", tags=["operations"])

CLIENT_PRIVATE = {"email", "phone", "address", "agreements"}


# ================================================================ clients
class ContactIn(In):
    name: str
    role: str = ""
    email: str = ""
    phone: str = ""


class ClientIn(In):
    kind: str | None = None
    name: str | None = None
    contact_person: str | None = None
    email: str | None = None
    phone: str | None = None
    address: str | None = None
    requirements: str | None = None
    agreements: str | None = None
    follow_up_date: date | None = None
    notes: str | None = None
    status: str | None = None
    contacts: list[ContactIn] | None = None


def client_out(db: Session, c: Client, p: Principal, detail: bool = False) -> dict:
    d = row_dict(c)
    d["projects"] = [{"id": x.id, "code": x.code, "name": x.name, "status": x.status}
                     for x in db.execute(select(Project).where(Project.client_id == c.id)).scalars()]
    if detail:
        d["contacts"] = [row_dict(x) for x in c.contacts]
        d["interactions"] = [{**row_dict(i), "user": user_label(db, i.user_id)} for i in db.execute(
            select(ClientInteraction).where(ClientInteraction.client_id == c.id).order_by(ClientInteraction.at.desc())).scalars()]
        d["meetings"] = [{"id": m.id, "title": m.title, "starts_at": m.starts_at.isoformat() + "Z"} for m in db.execute(
            select(Meeting).where(Meeting.project_id.in_([x["id"] for x in d["projects"]] or [-1]), Meeting.kind == "client")
            .order_by(Meeting.starts_at.desc())).scalars()]
    return d


@router.get("/clients")
def list_clients(status: str = "", q: str = "", p: Principal = Depends(require("clients.view")), db: Session = Depends(get_db)):
    query = select(Client).order_by(Client.name)
    if status:
        query = query.where(Client.status == status)
    if q:
        query = query.where(or_(Client.name.ilike(f"%{q}%"), Client.contact_person.ilike(f"%{q}%")))
    return [client_out(db, c, p) for c in db.execute(query).scalars()]


@router.get("/clients/{cid}")
def get_client(cid: int, p: Principal = Depends(require("clients.view")), db: Session = Depends(get_db)):
    return client_out(db, get_or_404(db, Client, cid, "Client"), p, True)


def _client_code(db: Session) -> str:
    n = db.execute(select(func.count(Client.id))).scalar() + 1
    while db.execute(select(Client.id).where(Client.client_code == f"CL-{n:04d}")).first():
        n += 1
    return f"CL-{n:04d}"


@router.post("/clients")
def create_client(body: ClientIn, p: Principal = Depends(require("clients.manage")), db: Session = Depends(get_db)):
    if not body.name:
        raise HTTPException(422, "Name is required")
    c = Client(client_code=_client_code(db))
    apply(c, body.model_dump(exclude_unset=True, exclude={"contacts"}))
    db.add(c)
    db.flush()
    for ct in body.contacts or []:
        db.add(ClientContact(client_id=c.id, **ct.model_dump()))
    sx.index_client(db, c)
    audit(db, p.id, "client.create", "client", c.id, c.name)
    db.commit()
    return {"id": c.id}


@router.patch("/clients/{cid}")
def update_client(cid: int, body: ClientIn, p: Principal = Depends(require("clients.manage")), db: Session = Depends(get_db)):
    c = get_or_404(db, Client, cid, "Client")
    if body.status and body.status not in {"potential", "active", "previous", "inactive"}:
        raise HTTPException(422, "Invalid status")
    changed = apply(c, body.model_dump(exclude_unset=True, exclude={"contacts"}))
    if body.contacts is not None:
        for x in list(c.contacts):
            db.delete(x)
        for ct in body.contacts:
            db.add(ClientContact(client_id=c.id, **ct.model_dump()))
    sx.index_client(db, c)
    audit(db, p.id, "client.update", "client", cid, ", ".join(changed))
    db.commit()
    return {"ok": True}


class InteractionIn(In):
    channel: str = "note"
    summary: str
    at: datetime | None = None


@router.post("/clients/{cid}/interactions")
def add_interaction(cid: int, body: InteractionIn, p: Principal = Depends(require("clients.manage")), db: Session = Depends(get_db)):
    get_or_404(db, Client, cid, "Client")
    i = ClientInteraction(client_id=cid, channel=body.channel, summary=body.summary, user_id=p.id,
                          at=to_utc_naive(body.at) if body.at else utcnow())
    db.add(i)
    db.commit()
    return row_dict(i)


# ================================================================ consultants & contractors
class ConsultantIn(In):
    name: str | None = None
    kind: str | None = None
    category: str | None = None
    contact_person: str | None = None
    email: str | None = None
    phone: str | None = None
    address: str | None = None
    expertise: str | None = None
    notes: str | None = None


@router.get("/consultants")
def list_consultants(category: str = "", q: str = "", p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    query = select(Consultant).order_by(Consultant.name)
    if category:
        query = query.where(Consultant.category == category)
    if q:
        query = query.where(or_(Consultant.name.ilike(f"%{q}%"), Consultant.expertise.ilike(f"%{q}%")))
    vis = visible_project_ids(db, p)
    out = []
    for c in db.execute(query).scalars():
        d = row_dict(c)
        links = db.execute(select(Project.id, Project.code, Project.name).join(ProjectConsultant, ProjectConsultant.project_id == Project.id)
                           .where(ProjectConsultant.consultant_id == c.id)).all()
        d["projects"] = [{"id": i, "code": co, "name": n} for i, co, n in links if vis is None or i in vis]
        out.append(d)
    return out


@router.get("/consultants/{cid}")
def get_consultant(cid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    c = get_or_404(db, Consultant, cid, "Consultant")
    d = row_dict(c)
    vis = visible_project_ids(db, p)
    d["projects"] = [{"id": i, "code": co, "name": n, "role": r} for i, co, n, r in db.execute(
        select(Project.id, Project.code, Project.name, ProjectConsultant.role).join(ProjectConsultant, ProjectConsultant.project_id == Project.id)
        .where(ProjectConsultant.consultant_id == cid)).all() if vis is None or i in vis]
    d["interactions"] = [{**row_dict(i), "user": user_label(db, i.user_id)} for i in db.execute(
        select(ClientInteraction).where(ClientInteraction.consultant_id == cid).order_by(ClientInteraction.at.desc())).scalars()]
    return d


@router.post("/consultants")
def create_consultant(body: ConsultantIn, p: Principal = Depends(require("consultants.manage")), db: Session = Depends(get_db)):
    if not body.name:
        raise HTTPException(422, "Name is required")
    if body.category and body.category not in CONSULTANT_CATEGORIES:
        raise HTTPException(422, "Invalid category")
    c = Consultant()
    apply(c, body.model_dump(exclude_unset=True))
    db.add(c)
    db.flush()
    sx.index_consultant(db, c)
    audit(db, p.id, "consultant.create", "consultant", c.id, c.name)
    db.commit()
    return {"id": c.id}


@router.patch("/consultants/{cid}")
def update_consultant(cid: int, body: ConsultantIn, p: Principal = Depends(require("consultants.manage")), db: Session = Depends(get_db)):
    c = get_or_404(db, Consultant, cid, "Consultant")
    if body.category and body.category not in CONSULTANT_CATEGORIES:
        raise HTTPException(422, "Invalid category")
    apply(c, body.model_dump(exclude_unset=True))
    sx.index_consultant(db, c)
    db.commit()
    return {"ok": True}


@router.post("/consultants/{cid}/interactions")
def consultant_interaction(cid: int, body: InteractionIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    get_or_404(db, Consultant, cid, "Consultant")
    i = ClientInteraction(consultant_id=cid, channel=body.channel, summary=body.summary, user_id=p.id,
                          at=to_utc_naive(body.at) if body.at else utcnow())
    db.add(i)
    db.commit()
    return row_dict(i)


# ================================================================ meetings
class MeetingIn(In):
    project_id: int | None = None
    title: str | None = None
    kind: str | None = None
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    location: str | None = None
    agenda: str | None = None
    minutes: str | None = None
    decisions: str | None = None
    action_items: list[dict] | None = None
    external_attendees: str | None = None
    attendee_ids: list[int] | None = None


def _can_see_meeting(db: Session, p: Principal, m: Meeting) -> bool:
    if m.project_id:
        vis = visible_project_ids(db, p)
        if vis is None or m.project_id in vis:
            return True
    return bool(db.execute(select(MeetingAttendee.user_id).where(MeetingAttendee.meeting_id == m.id,
                                                                 MeetingAttendee.user_id == p.id)).first()) or m.created_by == p.id


def meeting_out(db: Session, m: Meeting) -> dict:
    d = row_dict(m)
    d["attendees"] = [user_brief(db, a) for a in db.execute(select(MeetingAttendee.user_id).where(MeetingAttendee.meeting_id == m.id)).scalars()]
    pr = db.get(Project, m.project_id) if m.project_id else None
    d["project"] = {"id": pr.id, "code": pr.code, "name": pr.name} if pr else None
    return d


@router.get("/meetings")
def list_meetings(project_id: int | None = None, upcoming: bool = False, p: Principal = Depends(current_principal),
                  db: Session = Depends(get_db)):
    q = select(Meeting).order_by(Meeting.starts_at.desc() if not upcoming else Meeting.starts_at)
    if project_id:
        ensure_project_view(db, p, project_id)
        q = q.where(Meeting.project_id == project_id)
    if upcoming:
        q = q.where(Meeting.starts_at >= utcnow())
    return [meeting_out(db, m) for m in db.execute(q.limit(300)).scalars() if _can_see_meeting(db, p, m)]


@router.get("/meetings/{mid}")
def get_meeting(mid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    m = get_or_404(db, Meeting, mid, "Meeting")
    if not _can_see_meeting(db, p, m):
        raise HTTPException(404, "Meeting not found")
    return meeting_out(db, m)


def _save_meeting(db: Session, p: Principal, m: Meeting, body: MeetingIn) -> None:
    data = body.model_dump(exclude_unset=True, exclude={"attendee_ids"})
    for k in ("starts_at", "ends_at"):
        if data.get(k):
            data[k] = to_utc_naive(data[k])
    apply(m, data)
    if body.attendee_ids is not None:
        db.query(MeetingAttendee).filter(MeetingAttendee.meeting_id == m.id).delete()
        for uid in set(body.attendee_ids):
            if db.get(User, uid):
                db.add(MeetingAttendee(meeting_id=m.id, user_id=uid))


@router.post("/meetings")
def create_meeting(body: MeetingIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    if not body.title or not body.starts_at:
        raise HTTPException(422, "Title and start time are required")
    if body.project_id:
        ensure_project_view(db, p, body.project_id)
    m = Meeting(created_by=p.id, title=body.title, starts_at=to_utc_naive(body.starts_at))
    db.add(m)
    db.flush()
    _save_meeting(db, p, m, body)
    sx.index_meeting(db, m)
    notify(db, [u for u in (body.attendee_ids or []) if u != p.id], "meeting_invite", f"Meeting: {m.title}",
           f"{body.starts_at:%d %b %Y %H:%M}", f"/calendar?meeting={m.id}")
    audit(db, p.id, "meeting.create", "meeting", m.id, m.title, project_id=m.project_id)
    db.commit()
    return meeting_out(db, m)


@router.patch("/meetings/{mid}")
def update_meeting(mid: int, body: MeetingIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    m = get_or_404(db, Meeting, mid, "Meeting")
    if not _can_see_meeting(db, p, m):
        raise HTTPException(404, "Meeting not found")
    if not (m.created_by == p.id or (m.project_id and can_manage_project(db, p, m.project_id)) or p.has("projects.manage_all")):
        raise HTTPException(403, "Only the organizer or project manager can edit minutes")
    _save_meeting(db, p, m, body)
    sx.index_meeting(db, m)
    db.commit()
    return meeting_out(db, m)


class ActionToTaskIn(In):
    index: int
    assignee_id: int
    deadline: date | None = None


@router.post("/meetings/{mid}/action-to-task")
def action_to_task(mid: int, body: ActionToTaskIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    m = get_or_404(db, Meeting, mid, "Meeting")
    if not m.project_id:
        raise HTTPException(422, "Link the meeting to a project first")
    if not can_assign_tasks(db, p, m.project_id):
        raise HTTPException(403, "You cannot assign tasks in this project")
    items = list(m.action_items or [])
    if not 0 <= body.index < len(items):
        raise HTTPException(404, "Action item not found")
    item = dict(items[body.index])
    if item.get("task_id"):
        raise HTTPException(409, "Already converted")
    from .tasks import _ensure_members

    _ensure_members(db, p, m.project_id, [body.assignee_id])
    t = Task(project_id=m.project_id, title=item.get("text", "Action item")[:255], description=f"From meeting: {m.title}",
             assigned_by=p.id, deadline=body.deadline, source=f"meeting:{mid}", is_demo=m.is_demo)
    db.add(t)
    db.flush()
    db.add(TaskAssignee(task_id=t.id, user_id=body.assignee_id, assigned_by=p.id))
    item["task_id"], item["assignee_id"] = t.id, body.assignee_id
    items[body.index] = item
    m.action_items = items
    sx.index_task(db, t)
    notify(db, [body.assignee_id], "task_assigned", f"New task: {t.title}", f"From meeting {m.title}", f"/tasks/{t.id}")
    audit(db, p.id, "meeting.action_to_task", "task", t.id, t.title, project_id=m.project_id)
    db.commit()
    return {"task_id": t.id}


# ================================================================ site reports, issues, RFIs
class SiteReportIn(In):
    project_id: int | None = None
    visit_date: date | None = None
    contractor_id: int | None = None
    work_progress: str | None = None
    observations: str | None = None
    required_decisions: str | None = None
    photo_file_ids: list[int] | None = None
    status: str | None = None


class IssueIn(In):
    project_id: int | None = None
    site_report_id: int | None = None
    category: str | None = None
    description: str | None = None
    responsible_id: int | None = None
    follow_up_date: date | None = None
    status: str | None = None


@router.get("/site-reports")
def site_reports(project_id: int | None = None, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(SiteReport).order_by(SiteReport.visit_date.desc())
    vis = visible_project_ids(db, p)
    if project_id:
        ensure_project_view(db, p, project_id)
        q = q.where(SiteReport.project_id == project_id)
    elif vis is not None:
        q = q.where(SiteReport.project_id.in_(vis or {-1}))
    out = []
    for r in db.execute(q).scalars():
        d = row_dict(r)
        d["visitor"] = user_brief(db, r.visitor_id)
        c = db.get(Consultant, r.contractor_id) if r.contractor_id else None
        d["contractor"] = c.name if c else ""
        d["issues"] = [row_dict(i) for i in db.execute(select(SiteIssue).where(SiteIssue.site_report_id == r.id)).scalars()]
        pr = db.get(Project, r.project_id)
        d["project"] = {"id": pr.id, "code": pr.code, "name": pr.name}
        out.append(d)
    return out


@router.post("/site-reports")
def create_site_report(body: SiteReportIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    if not body.project_id or not body.visit_date:
        raise HTTPException(422, "Project and visit date are required")
    ensure_project_view(db, p, body.project_id)
    r = SiteReport(visitor_id=p.id)
    apply(r, body.model_dump(exclude_unset=True))
    db.add(r)
    audit(db, p.id, "site_report.create", "site_report", None, f"Site visit {body.visit_date}", project_id=body.project_id)
    db.commit()
    return row_dict(r)


@router.get("/site-issues")
def site_issues(project_id: int | None = None, status: str = "", p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(SiteIssue).order_by(SiteIssue.id.desc())
    vis = visible_project_ids(db, p)
    if project_id:
        ensure_project_view(db, p, project_id)
        q = q.where(SiteIssue.project_id == project_id)
    elif vis is not None:
        q = q.where(SiteIssue.project_id.in_(vis or {-1}))
    if status:
        q = q.where(SiteIssue.status.in_(status.split(",")))
    return [{**row_dict(i), "responsible": user_brief(db, i.responsible_id)} for i in db.execute(q).scalars()]


@router.post("/site-issues")
def create_issue(body: IssueIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    if not body.project_id or not body.description:
        raise HTTPException(422, "Project and description are required")
    ensure_project_view(db, p, body.project_id)
    if body.category and body.category not in SITE_ISSUE_CATEGORIES:
        raise HTTPException(422, "Invalid category")
    i = SiteIssue()
    apply(i, body.model_dump(exclude_unset=True))
    db.add(i)
    db.commit()
    return row_dict(i)


@router.patch("/site-issues/{iid}")
def update_issue(iid: int, body: IssueIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    i = get_or_404(db, SiteIssue, iid, "Issue")
    ensure_project_view(db, p, i.project_id)
    apply(i, body.model_dump(exclude_unset=True, exclude={"project_id"}))
    db.commit()
    return row_dict(i)


class IssueTaskIn(In):
    assignee_id: int
    deadline: date | None = None


@router.post("/site-issues/{iid}/to-task")
def issue_to_task(iid: int, body: IssueTaskIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    i = get_or_404(db, SiteIssue, iid, "Issue")
    ensure_project_view(db, p, i.project_id)
    if not can_assign_tasks(db, p, i.project_id):
        raise HTTPException(403, "You cannot assign tasks in this project")
    if i.task_id:
        raise HTTPException(409, "Already linked to a task")
    from .tasks import _ensure_members

    _ensure_members(db, p, i.project_id, [body.assignee_id])
    t = Task(project_id=i.project_id, title=f"Site issue: {i.description[:200]}", description=i.description,
             assigned_by=p.id, deadline=body.deadline or i.follow_up_date, source=f"site_issue:{iid}", priority="high")
    db.add(t)
    db.flush()
    db.add(TaskAssignee(task_id=t.id, user_id=body.assignee_id, assigned_by=p.id))
    i.task_id, i.status, i.responsible_id = t.id, "in_progress", body.assignee_id
    sx.index_task(db, t)
    notify(db, [body.assignee_id], "task_assigned", f"New task: {t.title}", "", f"/tasks/{t.id}")
    db.commit()
    return {"task_id": t.id}


class RFIIn(In):
    project_id: int | None = None
    subject: str | None = None
    question: str | None = None
    raised_by: str | None = None
    assigned_to: int | None = None
    due_date: date | None = None
    response: str | None = None
    status: str | None = None


@router.get("/rfis")
def rfis(project_id: int | None = None, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(RFI).order_by(RFI.id.desc())
    vis = visible_project_ids(db, p)
    if project_id:
        ensure_project_view(db, p, project_id)
        q = q.where(RFI.project_id == project_id)
    elif vis is not None:
        q = q.where(RFI.project_id.in_(vis or {-1}))
    return [{**row_dict(r), "assignee": user_brief(db, r.assigned_to)} for r in db.execute(q).scalars()]


@router.post("/rfis")
def create_rfi(body: RFIIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    if not body.project_id or not body.subject:
        raise HTTPException(422, "Project and subject are required")
    ensure_project_view(db, p, body.project_id)
    n = db.execute(select(func.count(RFI.id)).where(RFI.project_id == body.project_id)).scalar() + 1
    r = RFI(number=f"RFI-{n:03d}")
    apply(r, body.model_dump(exclude_unset=True))
    db.add(r)
    if r.assigned_to:
        notify(db, [r.assigned_to], "rfi", f"RFI assigned: {r.subject}", "", f"/projects/{r.project_id}?tab=rfis")
    db.commit()
    return row_dict(r)


@router.patch("/rfis/{rid}")
def update_rfi(rid: int, body: RFIIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    r = get_or_404(db, RFI, rid, "RFI")
    ensure_project_view(db, p, r.project_id)
    apply(r, body.model_dump(exclude_unset=True, exclude={"project_id"}))
    db.commit()
    return row_dict(r)


# ================================================================ BOQ / materials
class MaterialIn(In):
    project_id: int | None = None
    item_code: str | None = None
    description: str | None = None
    specification: str | None = None
    unit: str | None = None
    quantity: float | None = None
    estimated_rate: float | None = None
    quoted_rate: float | None = None
    approved_rate: float | None = None
    supplier_id: int | None = None
    approval_status: str | None = None
    delivery_status: str | None = None


VALID_UNITS = {"nos", "pcs", "sqm", "sqft", "rft", "rm", "m", "cum", "cft", "kg", "ton", "ltr", "set", "lot", "bag",
               "box", "roll", "sheet", "pair", "ls"}


def material_out(db: Session, m: Material) -> dict:
    d = row_dict(m)
    s = db.get(Consultant, m.supplier_id) if m.supplier_id else None
    d["supplier"] = s.name if s else ""
    qs = list(db.execute(select(SupplierQuotation).where(SupplierQuotation.material_id == m.id).order_by(SupplierQuotation.rate)).scalars())
    d["quotations"] = [row_dict(q) for q in qs]
    d["lowest_quote"] = qs[0].rate if qs else None
    rate = m.approved_rate or m.quoted_rate or m.estimated_rate or 0
    d["amount"] = round((m.quantity or 0) * rate, 2)
    return d


def _check_boq_access(db: Session, p: Principal, project_id: int, write: bool = False) -> None:
    ensure_project_view(db, p, project_id)
    if write and not (can_manage_project(db, p, project_id) or project_role(db, p, project_id) in {"architect", "designer"}):
        raise HTTPException(403, "You cannot edit this BOQ")


@router.get("/materials")
def materials(project_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    _check_boq_access(db, p, project_id)
    return [material_out(db, m) for m in db.execute(select(Material).where(Material.project_id == project_id)
                                                    .order_by(Material.item_code)).scalars()]


def _validate_material(data: dict) -> None:
    for k in ("quantity", "estimated_rate", "quoted_rate", "approved_rate"):
        if data.get(k) is not None and data[k] < 0:
            raise HTTPException(422, f"{k} cannot be negative")
    if data.get("unit") and data["unit"].lower() not in VALID_UNITS:
        raise HTTPException(422, f"Unknown unit '{data['unit']}'. Allowed: {', '.join(sorted(VALID_UNITS))}")


@router.post("/materials")
def create_material(body: MaterialIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    if not body.project_id or not body.description:
        raise HTTPException(422, "Project and description are required")
    _check_boq_access(db, p, body.project_id, True)
    data = body.model_dump(exclude_unset=True)
    _validate_material(data)
    m = Material(item_code=body.item_code or "")
    apply(m, data)
    if not m.item_code:
        n = db.execute(select(func.count(Material.id)).where(Material.project_id == body.project_id)).scalar() + 1
        m.item_code = f"M-{n:03d}"
    db.add(m)
    db.commit()
    return material_out(db, m)


@router.patch("/materials/{mid}")
def update_material(mid: int, body: MaterialIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    m = get_or_404(db, Material, mid, "Material")
    _check_boq_access(db, p, m.project_id, True)
    data = body.model_dump(exclude_unset=True, exclude={"project_id"})
    _validate_material(data)
    if "approval_status" in data and data["approval_status"] == "approved" and not can_manage_project(db, p, m.project_id):
        raise HTTPException(403, "Only the project manager approves materials")
    apply(m, data)
    db.commit()
    return material_out(db, m)


class QuoteIn(In):
    supplier_id: int | None = None
    supplier_name: str = ""
    rate: float
    quoted_on: date | None = None
    notes: str = ""


@router.post("/materials/{mid}/quotations")
def add_quote(mid: int, body: QuoteIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    m = get_or_404(db, Material, mid, "Material")
    _check_boq_access(db, p, m.project_id, True)
    if body.rate < 0:
        raise HTTPException(422, "Rate cannot be negative")
    name = body.supplier_name
    if body.supplier_id:
        s = get_or_404(db, Consultant, body.supplier_id, "Supplier")
        name = name or s.name
    q = SupplierQuotation(material_id=mid, **{**body.model_dump(), "supplier_name": name})
    db.add(q)
    db.commit()
    return material_out(db, m)


BOQ_COLUMNS = ["item_code", "description", "specification", "unit", "quantity", "estimated_rate", "quoted_rate",
               "approved_rate", "approval_status", "delivery_status"]


@router.get("/materials/export")
def export_boq(project_id: int, fmt: str = "csv", p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    _check_boq_access(db, p, project_id)
    pr = db.get(Project, project_id)
    rows = [material_out(db, m) for m in db.execute(select(Material).where(Material.project_id == project_id)).scalars()]
    cols = BOQ_COLUMNS + ["supplier", "lowest_quote", "amount"]
    if fmt == "xlsx":
        from openpyxl import Workbook

        wb = Workbook()
        ws = wb.active
        ws.title = "BOQ"
        ws.append([c.replace("_", " ").title() for c in cols])
        for r in rows:
            ws.append([r.get(c) for c in cols])
        buf = io.BytesIO()
        wb.save(buf)
        return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="BOQ-{pr.code}.xlsx"'})
    s = io.StringIO()
    w = csv.writer(s)
    w.writerow(cols)
    for r in rows:
        w.writerow([r.get(c) for c in cols])
    return Response(s.getvalue().encode("utf-8-sig"), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="BOQ-{pr.code}.csv"'})


@router.post("/materials/import")
async def import_boq(project_id: int, dry_run: bool = True, file: UploadFile = File(...),
                     p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """CSV/XLSX import with row-level validation. dry_run=true returns errors without saving."""
    _check_boq_access(db, p, project_id, True)
    raw = await file.read(10 * 1024 * 1024 + 1)
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(413, "Import file too large (10 MB max)")
    name = (file.filename or "").lower()
    records: list[dict] = []
    if name.endswith(".xlsx"):
        from openpyxl import load_workbook

        wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)  # formulas/macros are never executed
        ws = wb.active
        it = ws.iter_rows(values_only=True)
        header = [str(h or "").strip().lower().replace(" ", "_") for h in next(it, [])]
        for row in it:
            records.append({header[i]: v for i, v in enumerate(row) if i < len(header)})
    else:
        text = raw.decode("utf-8-sig", errors="replace")
        rd = csv.DictReader(io.StringIO(text))
        for row in rd:
            records.append({(k or "").strip().lower().replace(" ", "_"): v for k, v in row.items()})
    errors, good = [], []
    for i, r in enumerate(records, start=2):
        if not any(v not in (None, "") for v in r.values()):
            continue
        item = {}
        try:
            item["item_code"] = str(r.get("item_code") or "").strip()
            item["description"] = str(r.get("description") or "").strip()
            if not item["description"]:
                raise ValueError("description is required")
            item["specification"] = str(r.get("specification") or "")
            unit = str(r.get("unit") or "nos").strip().lower()
            if unit not in VALID_UNITS:
                raise ValueError(f"unknown unit '{unit}'")
            item["unit"] = unit
            for k in ("quantity", "estimated_rate", "quoted_rate", "approved_rate"):
                v = r.get(k)
                if v in (None, ""):
                    item[k] = 0.0 if k == "quantity" else None
                    continue
                f = float(str(v).replace(",", ""))
                if f < 0:
                    raise ValueError(f"{k} cannot be negative")
                item[k] = f
        except ValueError as exc:
            errors.append({"row": i, "error": str(exc)})
            continue
        good.append(item)
    if not dry_run and not errors:
        for item in good:
            db.add(Material(project_id=project_id, **item))
        audit(db, p.id, "boq.import", "project", project_id, f"Imported {len(good)} BOQ rows", project_id=project_id)
        db.commit()
    return {"valid_rows": len(good), "errors": errors, "saved": (not dry_run and not errors)}
