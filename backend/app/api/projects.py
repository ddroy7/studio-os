"""Project registry, teams, phases, milestones, notes, templates and activity."""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, File, UploadFile
from sqlalchemy import func, or_, select

from ..models import (AuditLog, Client, Consultant, Project, ProjectAlias, ProjectConsultant, ProjectFolderMapping,
                      ProjectMember, ProjectMilestone, ProjectNote, ProjectPhase, ProjectTemplate, StorageRoot, Task,
                      TaskAssignee, User, utcnow)
from ..security.rbac import PROJECT_ROLES
from ..services import search as sx
from ..services.access import (can_approve_in_project, can_assign_tasks, can_manage_project, ensure_project_manage,
                               ensure_project_view, project_role, visible_project_ids)
from ..services.common import (CONSULTANT_CATEGORIES, DISCIPLINES, PROJECT_STATUSES, PROJECT_TYPES, SITE_ISSUE_CATEGORIES,
                               TRANSFER_PURPOSES, get_setting, office_today)
from .deps import (Depends, HTTPException, In, Principal, Request, Session, apply, audit, client_ip, current_principal,
                   get_db, get_or_404, notify, require, require_any, row_dict, user_brief, user_label)

router = APIRouter(prefix="/api", tags=["projects"])

FINANCE_FIELDS = {"fee", "contract_value", "estimated_construction_cost", "payment_milestones", "expenses", "financial_notes"}


@router.get("/meta")
def meta(p: Principal = Depends(current_principal)):
    from ..models.work import TASK_STATUSES

    return {"project_types": PROJECT_TYPES, "project_statuses": PROJECT_STATUSES, "task_statuses": TASK_STATUSES,
            "disciplines": DISCIPLINES, "transfer_purposes": TRANSFER_PURPOSES, "project_roles": PROJECT_ROLES,
            "consultant_categories": CONSULTANT_CATEGORIES, "site_issue_categories": SITE_ISSUE_CATEGORIES,
            "drawing_states": ["wip", "shared", "under_review", "approved", "issued", "superseded", "archived"],
            "priorities": ["low", "normal", "high", "urgent"]}


def next_code(db: Session, year: int | None = None) -> str:
    fmt = get_setting(db, "project_code_format") or "PRJ-{year}-{seq:03d}"
    year = year or office_today(db).year
    seq = 1
    while True:
        code = fmt.format(year=year, yy=str(year)[2:], seq=seq)
        if not db.execute(select(Project.id).where(Project.code == code)).first():
            return code
        seq += 1


def project_summary(db: Session, pr: Project, p: Principal) -> dict:
    d = row_dict(pr, exclude=FINANCE_FIELDS)
    d["manager"] = user_brief(db, pr.manager_id)
    d["client_name"] = pr.client.name if pr.client else ""
    d["aliases"] = [a.alias for a in pr.aliases]
    d["member_count"] = len(pr.members)
    open_q = select(func.count(Task.id)).where(Task.project_id == pr.id, Task.status.notin_(["completed", "cancelled", "approved"]))
    d["open_tasks"] = db.execute(open_q).scalar()
    d["overdue_tasks"] = db.execute(open_q.where(Task.deadline < office_today(db))).scalar()
    d["my_role"] = project_role(db, p, pr.id)
    d["cover_url"] = f"/api/projects/{pr.id}/cover?v={pr.cover_image}" if pr.cover_image else ""
    return d


def cover_path(pr: Project):
    """Cover photos live in <data>/project-covers; only the bare file name is stored on the project."""
    from pathlib import Path

    from ..config import get_settings

    if not pr.cover_image:
        return None
    f = get_settings().data_dir / "project-covers" / Path(pr.cover_image).name
    return f if f.is_file() else None


@router.get("/projects/{pid}/cover")
def project_cover(pid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    from fastapi import Response

    pr = ensure_project_view(db, p, pid)
    f = cover_path(pr)
    if f is None:
        raise HTTPException(404, "No cover image")
    return Response(f.read_bytes(), media_type="image/jpeg",
                    headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"})


@router.post("/projects/{pid}/cover")
async def upload_project_cover(pid: int, request: Request, file: UploadFile = File(...), p: Principal = Depends(current_principal),
                               db: Session = Depends(get_db)):
    """Set the project's cover photo. Re-encoded as JPEG (max 1600 px, metadata dropped); originals are not kept."""
    import io
    import secrets

    from PIL import Image

    from ..config import get_settings

    pr = ensure_project_manage(db, p, pid)
    if not (file.filename or "").lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
        raise HTTPException(422, "Cover photo must be JPG, PNG or WebP")
    data = await file.read(10 * 1024 * 1024 + 1)
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "Cover photo must be under 10 MB")
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception:
        raise HTTPException(422, "Not a valid image")
    img = img.convert("RGB")
    img.thumbnail((1600, 1600))
    folder = get_settings().data_dir / "project-covers"
    folder.mkdir(parents=True, exist_ok=True)
    old = cover_path(pr)
    name = f"project-{pr.id}-{secrets.token_hex(4)}.jpg"
    img.save(folder / name, "JPEG", quality=85, optimize=True)
    pr.cover_image = name
    if old is not None and old.name != name:
        old.unlink(missing_ok=True)
    audit(db, p.id, "project.cover", "project", pr.id, f"Cover photo updated for {pr.code}", ip=client_ip(request))
    db.commit()
    return {"ok": True, "cover_url": f"/api/projects/{pr.id}/cover?v={name}"}


@router.delete("/projects/{pid}/cover")
def delete_project_cover(pid: int, request: Request, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    pr = ensure_project_manage(db, p, pid)
    old = cover_path(pr)
    pr.cover_image = ""
    if old is not None:
        old.unlink(missing_ok=True)
    audit(db, p.id, "project.cover", "project", pr.id, f"Cover photo removed for {pr.code}", ip=client_ip(request))
    db.commit()
    return {"ok": True}


@router.get("/projects")
def list_projects(status: str = "", project_type: str = "", q: str = "", mine: bool = False,
                  p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    query = select(Project).order_by(Project.updated_at.desc())
    vis = visible_project_ids(db, p)
    ids = vis
    if mine:
        ids = set(db.execute(select(ProjectMember.project_id).where(ProjectMember.user_id == p.id)).scalars()) | \
            set(db.execute(select(Project.id).where(Project.manager_id == p.id)).scalars())
    if ids is not None:
        query = query.where(Project.id.in_(ids or {-1}))
    if status:
        query = query.where(Project.status.in_(status.split(",")))
    if project_type:
        query = query.where(Project.project_type == project_type)
    if q:
        like = f"%{q}%"
        query = query.where(or_(Project.name.ilike(like), Project.code.ilike(like), Project.location.ilike(like)))
    return [project_summary(db, pr, p) for pr in db.execute(query).scalars()]


@router.get("/projects/next-code")
def get_next_code(p: Principal = Depends(require("projects.create")), db: Session = Depends(get_db)):
    return {"code": next_code(db)}


class MemberIn(In):
    user_id: int
    project_role: str = "member"
    responsibility: str = ""
    can_approve: bool = False


class ProjectIn(In):
    code: str | None = None
    name: str | None = None
    client_id: int | None = None
    project_type: str | None = None
    location: str | None = None
    address: str | None = None
    description: str | None = None
    site_area: str | None = None
    built_up_area: str | None = None
    scope: str | None = None
    design_services: str | None = None
    construction_services: str | None = None
    manager_id: int | None = None
    start_date: date | None = None
    target_date: date | None = None
    completion_date: date | None = None
    current_phase: str | None = None
    status: str | None = None
    priority: str | None = None
    progress: int | None = None
    notes: str | None = None
    tags: list[str] | None = None
    source: str | None = None
    template_key: str | None = None
    aliases: list[str] | None = None
    members: list[MemberIn] | None = None
    fee: float | None = None
    contract_value: float | None = None
    estimated_construction_cost: float | None = None
    payment_milestones: list[dict] | None = None
    expenses: list[dict] | None = None
    financial_notes: str | None = None


def _validate_project(data: dict) -> None:
    if "project_type" in data and data["project_type"] not in PROJECT_TYPES:
        raise HTTPException(422, "Invalid project type")
    if "status" in data and data["status"] not in PROJECT_STATUSES:
        raise HTTPException(422, "Invalid status")
    if "progress" in data and data["progress"] is not None and not 0 <= data["progress"] <= 100:
        raise HTTPException(422, "Progress must be 0-100")


def _add_member(db: Session, pr: Project, m: MemberIn, actor: int) -> ProjectMember:
    if m.project_role not in PROJECT_ROLES:
        raise HTTPException(422, "Invalid project role")
    u = db.get(User, m.user_id)
    if not u or not u.is_active:
        raise HTTPException(422, "User not found or inactive")
    existing = db.execute(select(ProjectMember).where(ProjectMember.project_id == pr.id,
                                                      ProjectMember.user_id == m.user_id)).scalar_one_or_none()
    if existing:
        existing.project_role, existing.responsibility, existing.can_approve = m.project_role, m.responsibility, m.can_approve
        return existing
    pm = ProjectMember(project_id=pr.id, user_id=m.user_id, project_role=m.project_role,
                       responsibility=m.responsibility, can_approve=m.can_approve)
    db.add(pm)
    notify(db, [m.user_id], "project_added", f"You were added to {pr.name}", f"Role: {m.project_role}",
           f"/projects/{pr.id}")
    _sync_project_channel(db, pr)
    return pm


def _sync_project_channel(db: Session, pr: Project) -> None:
    from .chat import ensure_project_channel

    db.flush()
    ensure_project_channel(db, pr)


@router.post("/projects")
def create_project(body: ProjectIn, request: Request, p: Principal = Depends(require("projects.create")),
                   db: Session = Depends(get_db)):
    data = body.model_dump(exclude_unset=True, exclude={"aliases", "members"})
    if not data.get("name"):
        raise HTTPException(422, "Project name is required")
    _validate_project(data)
    if (set(data) & FINANCE_FIELDS) and not p.has("finance.view"):
        raise HTTPException(403, "Financial fields require finance permission")
    code = (data.pop("code", None) or "").strip() or next_code(db)
    if db.execute(select(Project.id).where(Project.code == code)).first():
        raise HTTPException(409, f"Project code {code} already exists")
    pr = Project(code=code)
    apply(pr, data)
    db.add(pr)
    db.flush()
    tpl = db.execute(select(ProjectTemplate).where(ProjectTemplate.key == (body.template_key or ""))).scalar_one_or_none()
    if tpl:
        for i, ph in enumerate(tpl.phases):
            db.add(ProjectPhase(project_id=pr.id, name=ph["name"], sort_order=i,
                                requires_approval=bool(ph.get("requires_approval")), deliverables=ph.get("deliverables", [])))
        if not pr.current_phase and tpl.phases:
            pr.current_phase = tpl.phases[0]["name"]
    for a in body.aliases or []:
        if a.strip():
            db.add(ProjectAlias(project_id=pr.id, alias=a.strip()))
    if pr.manager_id:
        _add_member(db, pr, MemberIn(user_id=pr.manager_id, project_role="manager", can_approve=True), p.id)
    for m in body.members or []:
        _add_member(db, pr, m, p.id)
    db.flush()
    db.refresh(pr)
    _sync_project_channel(db, pr)
    sx.index_project(db, pr)
    audit(db, p.id, "project.create", "project", pr.id, f"Created project {pr.code} {pr.name}", project_id=pr.id,
          ip=client_ip(request))
    db.commit()
    return {"id": pr.id, "code": pr.code}


@router.get("/projects/{pid}")
def get_project(pid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    pr = ensure_project_view(db, p, pid)
    d = project_summary(db, pr, p)
    if p.has("finance.view"):
        d.update({k: getattr(pr, k) for k in FINANCE_FIELDS})
    d["members"] = [{**row_dict(m), "user": user_brief(db, m.user_id)} for m in pr.members]
    d["phases"] = [row_dict(ph) for ph in pr.phases]
    d["milestones"] = [row_dict(m) for m in db.execute(select(ProjectMilestone).where(ProjectMilestone.project_id == pid)
                                                       .order_by(ProjectMilestone.due_date)).scalars()]
    d["consultants"] = [{"id": c.id, "name": c.name, "category": c.category, "role": pc.role}
                        for pc, c in db.execute(select(ProjectConsultant, Consultant).join(Consultant, Consultant.id == ProjectConsultant.consultant_id)
                                                .where(ProjectConsultant.project_id == pid)).all()]
    maps = db.execute(select(ProjectFolderMapping, StorageRoot).join(StorageRoot, StorageRoot.id == ProjectFolderMapping.storage_root_id)
                      .where(ProjectFolderMapping.project_id == pid, ProjectFolderMapping.status == "approved")).all()
    d["folders"] = [{"mapping_id": m.id, "root_id": r.id, "root_name": r.name, "rel_path": m.rel_path,
                     **({"path": r.path} if p.has("storage.manage") else {})} for m, r in maps]
    tasks = db.execute(select(Task).where(Task.project_id == pid, Task.status.notin_(["completed", "cancelled"]),
                                          Task.deadline.is_not(None)).order_by(Task.deadline).limit(8)).scalars()
    d["upcoming"] = [{"id": t.id, "title": t.title, "deadline": t.deadline.isoformat(), "status": t.status} for t in tasks]
    counts = dict(db.execute(select(Task.status, func.count(Task.id)).where(Task.project_id == pid).group_by(Task.status)).all())
    d["task_counts"] = counts
    d["can_manage"] = can_manage_project(db, p, pid)
    d["can_assign"] = can_assign_tasks(db, p, pid)
    d["can_approve"] = can_approve_in_project(db, p, pid)
    return d


@router.patch("/projects/{pid}")
def update_project(pid: int, body: ProjectIn, request: Request, p: Principal = Depends(current_principal),
                   db: Session = Depends(get_db)):
    pr = ensure_project_manage(db, p, pid)
    data = body.model_dump(exclude_unset=True, exclude={"aliases", "members", "template_key"})
    _validate_project(data)
    if (set(data) & FINANCE_FIELDS) and not p.has("finance.view"):
        raise HTTPException(403, "Financial fields require finance permission")
    if "manager_id" in data and not p.has("projects.manage_all"):
        raise HTTPException(403, "Only administrators assign project managers")
    if "code" in data and data["code"] != pr.code:
        if db.execute(select(Project.id).where(Project.code == data["code"])).first():
            raise HTTPException(409, "Project code already exists")
    changed = apply(pr, data)
    if "manager_id" in changed and pr.manager_id:
        _add_member(db, pr, MemberIn(user_id=pr.manager_id, project_role="manager", can_approve=True), p.id)
    if body.aliases is not None:
        existing = {a.alias for a in pr.aliases}
        for a in set(body.aliases) - existing:
            db.add(ProjectAlias(project_id=pid, alias=a))
        for a in list(pr.aliases):
            if a.alias not in body.aliases:
                db.delete(a)
        changed.append("aliases")
    if pr.status == "completed" and not pr.completion_date:
        pr.completion_date = office_today(db)
    db.flush()
    sx.index_project(db, pr)
    if changed:
        audit(db, p.id, "project.update", "project", pid, f"Updated {', '.join(changed)}", project_id=pid,
              ip=client_ip(request))
    db.commit()
    return {"ok": True}


@router.post("/projects/{pid}/members")
def add_member(pid: int, body: MemberIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    pr = ensure_project_manage(db, p, pid)
    if body.project_role == "manager" and not p.has("projects.manage_all"):
        raise HTTPException(403, "Only administrators assign project managers")
    _add_member(db, pr, body, p.id)
    audit(db, p.id, "project.member_add", "project", pid, f"Added {user_label(db, body.user_id)} as {body.project_role}",
          project_id=pid)
    db.commit()
    return {"ok": True}


@router.delete("/projects/{pid}/members/{uid}")
def remove_member(pid: int, uid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_project_manage(db, p, pid)
    m = db.execute(select(ProjectMember).where(ProjectMember.project_id == pid, ProjectMember.user_id == uid)).scalar_one_or_none()
    if not m:
        raise HTTPException(404, "Member not found")
    db.delete(m)
    from ..models import ChatChannel, ChatMember

    ch = db.execute(select(ChatChannel).where(ChatChannel.kind == "project", ChatChannel.project_id == pid)).scalar_one_or_none()
    if ch:
        db.query(ChatMember).filter(ChatMember.channel_id == ch.id, ChatMember.user_id == uid).delete()
    audit(db, p.id, "project.member_remove", "project", pid, f"Removed {user_label(db, uid)}", project_id=pid)
    db.commit()
    return {"ok": True}


class PhaseIn(In):
    name: str | None = None
    sort_order: int | None = None
    status: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    deliverables: list | None = None
    requires_approval: bool | None = None


@router.post("/projects/{pid}/phases")
def add_phase(pid: int, body: PhaseIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    pr = ensure_project_manage(db, p, pid)
    ph = ProjectPhase(project_id=pid, name=body.name or "New phase",
                      sort_order=body.sort_order if body.sort_order is not None else len(pr.phases))
    apply(ph, body.model_dump(exclude_unset=True, exclude={"name", "sort_order"}))
    db.add(ph)
    db.commit()
    return row_dict(ph)


@router.patch("/projects/{pid}/phases/{phid}")
def update_phase(pid: int, phid: int, body: PhaseIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    pr = ensure_project_manage(db, p, pid)
    ph = db.get(ProjectPhase, phid)
    if not ph or ph.project_id != pid:
        raise HTTPException(404, "Phase not found")
    data = body.model_dump(exclude_unset=True)
    if data.get("status") and data["status"] not in {"pending", "active", "completed", "skipped"}:
        raise HTTPException(422, "Invalid phase status")
    if data.get("status") == "completed" and ph.requires_approval and not ph.approved_at:
        raise HTTPException(409, "This phase requires approval before completion")
    apply(ph, data)
    if data.get("status") == "active":
        pr.current_phase = ph.name
    audit(db, p.id, "phase.update", "project", pid, f"Phase '{ph.name}' updated", project_id=pid)
    db.commit()
    return row_dict(ph)


@router.post("/projects/{pid}/phases/{phid}/approve")
def approve_phase(pid: int, phid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_project_view(db, p, pid)
    if not can_approve_in_project(db, p, pid):
        raise HTTPException(403, "Not authorized to approve this phase")
    ph = db.get(ProjectPhase, phid)
    if not ph or ph.project_id != pid:
        raise HTTPException(404, "Phase not found")
    ph.approved_by, ph.approved_at = p.id, utcnow()
    audit(db, p.id, "phase.approve", "project", pid, f"Phase '{ph.name}' approved", project_id=pid)
    db.commit()
    return {"ok": True}


@router.delete("/projects/{pid}/phases/{phid}")
def delete_phase(pid: int, phid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_project_manage(db, p, pid)
    ph = db.get(ProjectPhase, phid)
    if not ph or ph.project_id != pid:
        raise HTTPException(404, "Phase not found")
    db.delete(ph)
    db.commit()
    return {"ok": True}


class MilestoneIn(In):
    title: str
    due_date: date | None = None
    kind: str = "milestone"
    phase_id: int | None = None
    done: bool = False


@router.post("/projects/{pid}/milestones")
def add_milestone(pid: int, body: MilestoneIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_project_manage(db, p, pid)
    m = ProjectMilestone(project_id=pid, **body.model_dump())
    db.add(m)
    db.commit()
    return row_dict(m)


@router.patch("/projects/{pid}/milestones/{mid}")
def update_milestone(pid: int, mid: int, body: MilestoneIn, p: Principal = Depends(current_principal),
                     db: Session = Depends(get_db)):
    ensure_project_manage(db, p, pid)
    m = db.get(ProjectMilestone, mid)
    if not m or m.project_id != pid:
        raise HTTPException(404, "Milestone not found")
    apply(m, body.model_dump(exclude_unset=True))
    db.commit()
    return row_dict(m)


class NoteIn(In):
    body: str


@router.get("/projects/{pid}/notes")
def notes(pid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_project_view(db, p, pid)
    rows = db.execute(select(ProjectNote).where(ProjectNote.project_id == pid).order_by(ProjectNote.created_at.desc())).scalars()
    return [{**row_dict(n), "user": user_brief(db, n.user_id)} for n in rows]


@router.post("/projects/{pid}/notes")
def add_note(pid: int, body: NoteIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_project_view(db, p, pid)
    if not body.body:
        raise HTTPException(422, "Empty note")
    n = ProjectNote(project_id=pid, user_id=p.id, body=body.body[:10000])
    db.add(n)
    audit(db, p.id, "project.note", "project", pid, body.body[:140], project_id=pid)
    db.commit()
    return row_dict(n)


@router.get("/projects/{pid}/activity")
def activity(pid: int, limit: int = 100, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_project_view(db, p, pid)
    rows = db.execute(select(AuditLog).where(AuditLog.project_id == pid).order_by(AuditLog.at.desc()).limit(min(limit, 500))).scalars()
    return [{"id": a.id, "at": a.at.isoformat() + "Z", "action": a.action, "summary": a.summary,
             "user": user_label(db, a.user_id)} for a in rows]


class ConsultantLinkIn(In):
    consultant_id: int
    role: str = ""


@router.post("/projects/{pid}/consultants")
def link_consultant(pid: int, body: ConsultantLinkIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_project_manage(db, p, pid)
    get_or_404(db, Consultant, body.consultant_id, "Consultant")
    if not db.execute(select(ProjectConsultant.id).where(ProjectConsultant.project_id == pid,
                                                         ProjectConsultant.consultant_id == body.consultant_id)).first():
        db.add(ProjectConsultant(project_id=pid, consultant_id=body.consultant_id, role=body.role))
    db.commit()
    return {"ok": True}


@router.delete("/projects/{pid}/consultants/{cid}")
def unlink_consultant(pid: int, cid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_project_manage(db, p, pid)
    db.query(ProjectConsultant).filter(ProjectConsultant.project_id == pid, ProjectConsultant.consultant_id == cid).delete()
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- templates
@router.get("/project-templates")
def templates(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    return [row_dict(t) for t in db.execute(select(ProjectTemplate).order_by(ProjectTemplate.id)).scalars()]


class TemplateIn(In):
    key: str | None = None
    name: str
    phases: list[dict]


@router.put("/project-templates/{key}")
def save_template(key: str, body: TemplateIn, p: Principal = Depends(require_any("projects.manage_all", "settings.manage")),
                  db: Session = Depends(get_db)):
    t = db.execute(select(ProjectTemplate).where(ProjectTemplate.key == key)).scalar_one_or_none()
    phases = [{"name": str(ph.get("name", "")).strip(), "requires_approval": bool(ph.get("requires_approval")),
               "deliverables": list(ph.get("deliverables", []))} for ph in body.phases if str(ph.get("name", "")).strip()]
    if t is None:
        t = ProjectTemplate(key=key, name=body.name, phases=phases)
        db.add(t)
    else:
        t.name, t.phases = body.name, phases
    audit(db, p.id, "template.save", "project_template", None, f"Template {key} saved")
    db.commit()
    return row_dict(t)


# ---------------------------------------------------------------- my projects quick list (for pickers)
@router.get("/projects-brief")
def projects_brief(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    vis = visible_project_ids(db, p)
    q = select(Project.id, Project.code, Project.name, Project.status).order_by(Project.name)
    if vis is not None:
        q = q.where(Project.id.in_(vis or {-1}))
    return [{"id": i, "code": c, "name": n, "status": s} for i, c, n, s in db.execute(q).all()]


@router.get("/clients-brief")
def clients_brief(p: Principal = Depends(require_any("clients.view", "projects.create")), db: Session = Depends(get_db)):
    return [{"id": c.id, "name": c.name} for c in db.execute(select(Client).order_by(Client.name)).scalars()]
