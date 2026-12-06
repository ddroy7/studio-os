"""Tasks: assignment, workflow (submit / revision / approve), comments, attachments, dependencies."""
from __future__ import annotations

from datetime import date, timedelta

from fastapi import APIRouter
from sqlalchemy import func, or_, select

from ..models import (FileRecord, FileVersion, Project, ProjectMember, Task, TaskAssignee, TaskAttachment, TaskComment,
                      TaskDependency, TaskReview, TimeEntry, User, utcnow)
from ..models.work import TASK_STATUSES
from ..services import search as sx
from ..services.access import (FileAccess, active_assignee_ids, can_approve_in_project, can_assign_tasks,
                               ensure_project_view, ensure_task_view, project_role, visible_project_ids)
from ..services.common import office_today
from ..services.filesvc import record_source_version
from .deps import (Depends, HTTPException, In, Principal, Request, Session, apply, audit, client_ip, current_principal,
                   get_db, notify, row_dict, user_brief, user_label)

router = APIRouter(prefix="/api", tags=["tasks"])

OPEN = ["todo", "in_progress", "blocked", "submitted", "revision_required"]


def task_out(db: Session, t: Task, brief: bool = True) -> dict:
    d = row_dict(t)
    pr = db.get(Project, t.project_id)
    d["project"] = {"id": pr.id, "code": pr.code, "name": pr.name} if pr else None
    d["assignees"] = [user_brief(db, a.user_id) for a in t.assignees if a.active]
    d["reviewer"] = user_brief(db, t.reviewer_id)
    d["actual_hours"] = round(db.execute(select(func.coalesce(func.sum(TimeEntry.hours), 0)).where(TimeEntry.task_id == t.id)).scalar(), 2)
    d["overdue"] = bool(t.deadline and t.deadline < office_today(db) and t.status in OPEN)
    d["subtask_count"] = db.execute(select(func.count(Task.id)).where(Task.parent_id == t.id)).scalar()
    return d


def _visible_task_query(db: Session, p: Principal):
    q = select(Task)
    if p.has("tasks.manage_all") or p.has("projects.view_all"):
        return q
    managed = [pid for pid, role in db.execute(select(ProjectMember.project_id, ProjectMember.project_role)
                                               .where(ProjectMember.user_id == p.id)).all() if role in {"manager", "architect"}]
    managed += list(db.execute(select(Project.id).where(Project.manager_id == p.id)).scalars())
    mine = select(TaskAssignee.task_id).where(TaskAssignee.user_id == p.id, TaskAssignee.active.is_(True))
    return q.where(or_(Task.id.in_(mine), Task.reviewer_id == p.id, Task.assigned_by == p.id,
                       Task.project_id.in_(managed or [-1])))


@router.get("/tasks")
def list_tasks(project_id: int | None = None, assignee_id: int | None = None, status: str = "", q: str = "",
               mine: bool = False, include_closed: bool = True, due_from: date | None = None, due_to: date | None = None,
               p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    query = _visible_task_query(db, p)
    if project_id:
        ensure_project_view(db, p, project_id)
        query = query.where(Task.project_id == project_id)
    if mine:
        query = query.where(Task.id.in_(select(TaskAssignee.task_id).where(TaskAssignee.user_id == p.id, TaskAssignee.active.is_(True))))
    if assignee_id:
        query = query.where(Task.id.in_(select(TaskAssignee.task_id).where(TaskAssignee.user_id == assignee_id, TaskAssignee.active.is_(True))))
    if status:
        query = query.where(Task.status.in_(status.split(",")))
    elif not include_closed:
        query = query.where(Task.status.in_(OPEN))
    if q:
        query = query.where(Task.title.ilike(f"%{q}%"))
    if due_from:
        query = query.where(Task.deadline >= due_from)
    if due_to:
        query = query.where(Task.deadline <= due_to)
    rows = db.execute(query.order_by(Task.deadline.is_(None), Task.deadline, Task.id).limit(1000)).scalars()
    return [task_out(db, t) for t in rows]


@router.get("/tasks/my")
def my_tasks(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    today = office_today(db)
    mine_ids = select(TaskAssignee.task_id).where(TaskAssignee.user_id == p.id, TaskAssignee.active.is_(True))
    tasks = list(db.execute(select(Task).where(Task.id.in_(mine_ids), Task.status.in_(OPEN))
                            .order_by(Task.deadline.is_(None), Task.deadline)).scalars())
    review = list(db.execute(select(Task).where(Task.status == "submitted", or_(Task.reviewer_id == p.id,
                                                                                Task.project_id.in_(_approvable_projects(db, p))))
                             ).scalars())
    review = [t for t in review if p.id not in active_assignee_ids(db, t.id)]
    out = {"today": [], "overdue": [], "upcoming": [], "revision": [], "no_deadline": [], "submitted": [],
           "to_review": [task_out(db, t) for t in review]}
    for t in tasks:
        d = task_out(db, t)
        if t.status == "revision_required":
            out["revision"].append(d)
        elif t.status == "submitted":
            out["submitted"].append(d)
        elif t.deadline is None:
            out["no_deadline"].append(d)
        elif t.deadline < today:
            out["overdue"].append(d)
        elif t.deadline == today or (t.start_date and t.start_date <= today and t.status == "in_progress"):
            out["today"].append(d)
        else:
            out["upcoming"].append(d)
    return out


def _approvable_projects(db: Session, p: Principal) -> list[int]:
    if p.has("tasks.approve_all"):
        return list(db.execute(select(Project.id)).scalars())
    ids = [pid for pid, role, ca in db.execute(select(ProjectMember.project_id, ProjectMember.project_role, ProjectMember.can_approve)
                                               .where(ProjectMember.user_id == p.id)).all() if role == "manager" or ca]
    return ids + list(db.execute(select(Project.id).where(Project.manager_id == p.id)).scalars())


class TaskIn(In):
    project_id: int | None = None
    phase_id: int | None = None
    parent_id: int | None = None
    title: str | None = None
    description: str | None = None
    reviewer_id: int | None = None
    priority: str | None = None
    status: str | None = None
    start_date: date | None = None
    deadline: date | None = None
    estimated_hours: float | None = None
    progress: int | None = None
    checklist: list[dict] | None = None
    recurrence: str | None = None
    related_drawing_ids: list[int] | None = None
    assignee_ids: list[int] | None = None
    file_ids: list[int] | None = None
    depends_on: list[int] | None = None
    source: str | None = None


def _ensure_members(db: Session, p: Principal, project_id: int, user_ids: list[int]) -> None:
    members = set(db.execute(select(ProjectMember.user_id).where(ProjectMember.project_id == project_id)).scalars())
    for uid in user_ids:
        u = db.get(User, uid)
        if not u or not u.is_active:
            raise HTTPException(422, f"User {uid} not found or inactive")
        if uid not in members:
            if p.has("tasks.manage_all"):
                db.add(ProjectMember(project_id=project_id, user_id=uid, project_role="member"))
            else:
                raise HTTPException(422, f"{user_label(db, uid)} is not a member of this project team")
    db.flush()


def _attach_files(db: Session, p: Principal, task: Task, file_ids: list[int]) -> None:
    fa = FileAccess(db, p)
    for fid in file_ids:
        f = db.get(FileRecord, fid)
        if not f or not fa.can(f, "view"):
            raise HTTPException(404, f"File {fid} not found")
        if not (fa.can(f, "share") or fa.can(f, "manage")):
            raise HTTPException(403, f"You cannot share '{f.name}' with others")
        if not db.execute(select(TaskAttachment.id).where(TaskAttachment.task_id == task.id, TaskAttachment.file_id == fid)).first():
            db.add(TaskAttachment(task_id=task.id, file_id=fid, added_by=p.id))
            audit(db, p.id, "task.file_authorized", "file", fid, f"'{f.name}' attached to task #{task.id} (grants assignee access)",
                  project_id=task.project_id)


@router.post("/tasks")
def create_task(body: TaskIn, request: Request, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    if not body.project_id or not body.title:
        raise HTTPException(422, "Project and title are required")
    ensure_project_view(db, p, body.project_id)
    if not can_assign_tasks(db, p, body.project_id):
        raise HTTPException(403, "You cannot assign tasks in this project")
    if body.priority and body.priority not in {"low", "normal", "high", "urgent"}:
        raise HTTPException(422, "Invalid priority")
    if body.recurrence and body.recurrence not in {"daily", "weekly", "monthly"}:
        raise HTTPException(422, "Invalid recurrence")
    assignees = list(dict.fromkeys(body.assignee_ids or []))
    _ensure_members(db, p, body.project_id, assignees)
    data = body.model_dump(exclude_unset=True, exclude={"assignee_ids", "file_ids", "depends_on"})
    data.pop("status", None)
    t = Task(assigned_by=p.id, status="todo")
    apply(t, data)
    if t.reviewer_id is None:
        pr = db.get(Project, body.project_id)
        t.reviewer_id = pr.manager_id if pr and pr.manager_id not in assignees else p.id if p.id not in assignees else None
    db.add(t)
    db.flush()
    for uid in assignees:
        db.add(TaskAssignee(task_id=t.id, user_id=uid, assigned_by=p.id))
    _attach_files(db, p, t, body.file_ids or [])
    for dep in body.depends_on or []:
        if dep != t.id and db.get(Task, dep):
            db.add(TaskDependency(task_id=t.id, depends_on_id=dep))
    sx.index_task(db, t)
    notify(db, assignees, "task_assigned", f"New task: {t.title}",
           f"Due {t.deadline:%d %b %Y}" if t.deadline else "", f"/tasks/{t.id}")
    audit(db, p.id, "task.create", "task", t.id, f"Created task '{t.title}' for {', '.join(user_label(db, u) for u in assignees) or 'nobody'}",
          project_id=t.project_id, ip=client_ip(request))
    db.commit()
    return {"id": t.id}


@router.get("/tasks/{tid}")
def get_task(tid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = ensure_task_view(db, p, tid)
    d = task_out(db, t, brief=False)
    d["assignment_history"] = [{**row_dict(a), "user": user_brief(db, a.user_id), "by": user_label(db, a.assigned_by)}
                               for a in sorted(t.assignees, key=lambda a: a.assigned_at)]
    d["assigned_by_user"] = user_brief(db, t.assigned_by)
    d["comments"] = [{**row_dict(c), "user": user_brief(db, c.user_id)} for c in db.execute(
        select(TaskComment).where(TaskComment.task_id == tid).order_by(TaskComment.created_at)).scalars()]
    d["reviews"] = []
    for r in db.execute(select(TaskReview).where(TaskReview.task_id == tid).order_by(TaskReview.created_at)).scalars():
        rd = {**row_dict(r), "user": user_brief(db, r.user_id)}
        if r.file_version_id:
            v = db.get(FileVersion, r.file_version_id)
            rd["file_version"] = v and {"id": v.id, "version_no": v.version_no, "sha256": v.sha256, "label": v.label,
                                        "name": v.original_name}
        d["reviews"].append(rd)
    fa = FileAccess(db, p)
    atts = []
    for a in db.execute(select(TaskAttachment).where(TaskAttachment.task_id == tid)).scalars():
        f = db.get(FileRecord, a.file_id)
        if f:
            acts = fa.actions_for(f)
            atts.append({"id": a.id, "file_id": f.id, "name": f.name if "view" in acts else "(restricted file)",
                         "category": f.category, "revision": f.detected_revision, "size": f.size,
                         "can_download": "download" in acts, "can_preview": "preview" in acts, "status": f.status})
    d["attachments"] = atts
    d["dependencies"] = [{"id": x.id, "title": x.title, "status": x.status} for x in db.execute(
        select(Task).join(TaskDependency, TaskDependency.depends_on_id == Task.id).where(TaskDependency.task_id == tid)).scalars()]
    d["subtasks"] = [task_out(db, s) for s in db.execute(select(Task).where(Task.parent_id == tid)).scalars()]
    is_assignee = p.id in active_assignee_ids(db, tid)
    d["permissions"] = {
        "edit": can_assign_tasks(db, p, t.project_id),
        "work": is_assignee,
        "review": (t.reviewer_id == p.id or can_approve_in_project(db, p, t.project_id)) and not is_assignee,
    }
    return d


@router.patch("/tasks/{tid}")
def update_task(tid: int, body: TaskIn, request: Request, p: Principal = Depends(current_principal),
                db: Session = Depends(get_db)):
    t = ensure_task_view(db, p, tid)
    data = body.model_dump(exclude_unset=True, exclude={"assignee_ids", "file_ids", "depends_on", "project_id"})
    manager = can_assign_tasks(db, p, t.project_id)
    is_assignee = p.id in active_assignee_ids(db, tid)
    if not manager:
        if not is_assignee:
            raise HTTPException(403, "You cannot edit this task")
        allowed = {"progress", "checklist", "status", "description"}
        if set(data) - allowed:
            raise HTTPException(403, "Assignees may update progress, checklist, status and notes only")
        if "status" in data and data["status"] not in {"todo", "in_progress", "blocked"}:
            raise HTTPException(403, "Use Submit for review to change this status")
    if "status" in data:
        if data["status"] not in TASK_STATUSES:
            raise HTTPException(422, "Invalid status")
        if data["status"] in {"approved"}:
            raise HTTPException(422, "Use the approve action")
    if "progress" in data and data["progress"] is not None and not 0 <= data["progress"] <= 100:
        raise HTTPException(422, "Progress must be 0-100")
    changed = apply(t, data)
    if body.file_ids:
        _attach_files(db, p, t, body.file_ids)
    if body.depends_on is not None and manager:
        db.query(TaskDependency).filter(TaskDependency.task_id == tid).delete()
        for dep in body.depends_on:
            if dep != tid and db.get(Task, dep):
                db.add(TaskDependency(task_id=tid, depends_on_id=dep))
    if t.status == "completed" and not t.completed_at:
        t.completed_at = utcnow()
        _spawn_recurrence(db, t)
    sx.index_task(db, t)
    if changed:
        audit(db, p.id, "task.update", "task", tid, f"Updated {', '.join(changed)}", project_id=t.project_id,
              ip=client_ip(request))
    db.commit()
    return {"ok": True}


def _spawn_recurrence(db: Session, t: Task) -> None:
    if not t.recurrence or not t.deadline:
        return
    delta = {"daily": timedelta(days=1), "weekly": timedelta(weeks=1), "monthly": timedelta(days=30)}[t.recurrence]
    nt = Task(project_id=t.project_id, phase_id=t.phase_id, title=t.title, description=t.description,
              assigned_by=t.assigned_by, reviewer_id=t.reviewer_id, priority=t.priority, estimated_hours=t.estimated_hours,
              deadline=t.deadline + delta, start_date=(t.start_date + delta) if t.start_date else None,
              checklist=[{**c, "done": False} for c in (t.checklist or [])], recurrence=t.recurrence, is_demo=t.is_demo)
    db.add(nt)
    db.flush()
    for a in t.assignees:
        if a.active:
            db.add(TaskAssignee(task_id=nt.id, user_id=a.user_id, assigned_by=t.assigned_by))


# ---------------------------------------------------------------- workflow
class ActionIn(In):
    comments: str = ""
    file_id: int | None = None
    file_version_id: int | None = None


def _require_assignee(db: Session, p: Principal, t: Task) -> None:
    if p.id not in active_assignee_ids(db, t.id):
        raise HTTPException(403, "Only the assigned employee can do this")


@router.post("/tasks/{tid}/start")
def start_task(tid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = ensure_task_view(db, p, tid)
    _require_assignee(db, p, t)
    blockers = db.execute(select(Task).join(TaskDependency, TaskDependency.depends_on_id == Task.id)
                          .where(TaskDependency.task_id == tid, Task.status.notin_(["completed", "approved", "cancelled"]))).scalars().all()
    if blockers:
        raise HTTPException(409, "Waiting on: " + ", ".join(b.title for b in blockers))
    t.status = "in_progress"
    t.start_date = t.start_date or office_today(db)
    audit(db, p.id, "task.start", "task", tid, "Started work", project_id=t.project_id)
    db.commit()
    return {"ok": True}


@router.post("/tasks/{tid}/submit")
def submit_task(tid: int, body: ActionIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = ensure_task_view(db, p, tid)
    _require_assignee(db, p, t)
    if t.status not in {"todo", "in_progress", "revision_required", "blocked"}:
        raise HTTPException(409, f"Cannot submit a task that is {t.status}")
    version = None
    if body.file_id:
        f = db.get(FileRecord, body.file_id)
        fa = FileAccess(db, p)
        if not f or not fa.can(f, "view"):
            raise HTTPException(404, "File not found")
        if body.file_version_id:
            # an uploaded revision stored in application storage (source folder untouched)
            version = db.get(FileVersion, body.file_version_id)
            if not version or version.file_id != f.id:
                raise HTTPException(422, "That version does not belong to the selected file")
        else:
            version = record_source_version(db, f, p.id, f"Submitted for task #{tid}")
        if not db.execute(select(TaskAttachment.id).where(TaskAttachment.task_id == tid, TaskAttachment.file_id == f.id)).first():
            db.add(TaskAttachment(task_id=tid, file_id=f.id, added_by=p.id))
        f.review_status = "for_review"
    t.status = "submitted"
    t.progress = max(t.progress, 90)
    db.add(TaskReview(task_id=tid, kind="submission", user_id=p.id, comments=body.comments, file_id=body.file_id,
                      file_version_id=version.id if version else None))
    reviewers = [t.reviewer_id] if t.reviewer_id else []
    if not reviewers:
        pr = db.get(Project, t.project_id)
        reviewers = [pr.manager_id] if pr and pr.manager_id else []
    notify(db, reviewers, "review_request", f"Review requested: {t.title}", body.comments[:200], f"/tasks/{tid}")
    audit(db, p.id, "task.submit", "task", tid, "Submitted for review" + (f" with file version {version.version_no}" if version else ""),
          project_id=t.project_id)
    db.commit()
    return {"ok": True, "file_version_id": version.id if version else None}


def _require_reviewer(db: Session, p: Principal, t: Task) -> None:
    if p.id in active_assignee_ids(db, t.id):
        raise HTTPException(403, "You cannot review or approve your own work")
    if not (t.reviewer_id == p.id or can_approve_in_project(db, p, t.project_id)):
        raise HTTPException(403, "You are not authorized to review this task")


def _latest_submission(db: Session, tid: int) -> TaskReview | None:
    return db.execute(select(TaskReview).where(TaskReview.task_id == tid, TaskReview.kind == "submission")
                      .order_by(TaskReview.id.desc())).scalars().first()


@router.post("/tasks/{tid}/request-revision")
def request_revision(tid: int, body: ActionIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = ensure_task_view(db, p, tid)
    _require_reviewer(db, p, t)
    if t.status != "submitted":
        raise HTTPException(409, "Task is not awaiting review")
    if not body.comments:
        raise HTTPException(422, "Please describe the revision required")
    sub = _latest_submission(db, tid)
    t.status = "revision_required"
    db.add(TaskReview(task_id=tid, kind="revision_required", user_id=p.id, comments=body.comments,
                      file_id=sub.file_id if sub else None, file_version_id=sub.file_version_id if sub else None))
    notify(db, active_assignee_ids(db, tid), "revision_required", f"Revision required: {t.title}", body.comments[:200],
           f"/tasks/{tid}")
    audit(db, p.id, "task.revision_required", "task", tid, body.comments[:200], project_id=t.project_id)
    db.commit()
    return {"ok": True}


@router.post("/tasks/{tid}/approve")
def approve_task(tid: int, body: ActionIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = ensure_task_view(db, p, tid)
    _require_reviewer(db, p, t)
    if t.status != "submitted":
        raise HTTPException(409, "Task is not awaiting review")
    sub = _latest_submission(db, tid)
    if sub and sub.file_version_id:
        if body.file_version_id and body.file_version_id != sub.file_version_id:
            raise HTTPException(409, "A newer submission exists. Review the latest file version before approving.")
        # verify the reviewed file has not changed since submission
        v = db.get(FileVersion, sub.file_version_id)
        f = db.get(FileRecord, sub.file_id) if sub.file_id else None
        if f and v and v.kind == "source":
            try:
                cur = record_source_version(db, f, p.id, "Checked at approval")
                if cur.id != v.id:
                    raise HTTPException(409, "The submitted file changed after submission. Ask for a resubmission.")
            except HTTPException as exc:
                if exc.status_code == 409:
                    raise
        if f:
            f.review_status = "approved"
    t.status = "approved"
    t.progress = 100
    t.completed_at = utcnow()
    db.add(TaskReview(task_id=tid, kind="approved", user_id=p.id, comments=body.comments,
                      file_id=sub.file_id if sub else None, file_version_id=sub.file_version_id if sub else None))
    _spawn_recurrence(db, t)
    notify(db, active_assignee_ids(db, tid), "task_approved", f"Approved: {t.title}", body.comments[:200], f"/tasks/{tid}")
    audit(db, p.id, "task.approve", "task", tid, f"Approved{' file version #' + str(sub.file_version_id) if sub and sub.file_version_id else ''}",
          project_id=t.project_id)
    db.commit()
    return {"ok": True}


class ReassignIn(In):
    user_ids: list[int]
    note: str = ""


@router.post("/tasks/{tid}/reassign")
def reassign(tid: int, body: ReassignIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = ensure_task_view(db, p, tid)
    if not can_assign_tasks(db, p, t.project_id):
        raise HTTPException(403, "You cannot reassign this task")
    _ensure_members(db, p, t.project_id, body.user_ids)
    current = {a.user_id: a for a in t.assignees if a.active}
    new = set(body.user_ids)
    for uid, a in current.items():
        if uid not in new:
            a.active, a.unassigned_at = False, utcnow()  # preserved as history
    for uid in new - set(current):
        db.add(TaskAssignee(task_id=tid, user_id=uid, assigned_by=p.id))
    db.add(TaskReview(task_id=tid, kind="reassigned", user_id=p.id,
                      comments=f"{', '.join(user_label(db, u) for u in current)} → {', '.join(user_label(db, u) for u in new)}. {body.note}"))
    notify(db, new - set(current), "task_reassigned", f"Task assigned to you: {t.title}", body.note, f"/tasks/{tid}")
    notify(db, set(current) - new, "task_reassigned", f"Task reassigned: {t.title}", body.note, f"/tasks/{tid}")
    audit(db, p.id, "task.reassign", "task", tid, "Reassigned", project_id=t.project_id)
    db.commit()
    return {"ok": True}


class BulkIn(In):
    task_ids: list[int]
    user_id: int


@router.post("/tasks/bulk-assign")
def bulk_assign(body: BulkIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    done = 0
    for tid in body.task_ids:
        t = ensure_task_view(db, p, tid)
        if not can_assign_tasks(db, p, t.project_id):
            raise HTTPException(403, f"You cannot assign task #{tid}")
        _ensure_members(db, p, t.project_id, [body.user_id])
        if body.user_id not in active_assignee_ids(db, tid):
            db.add(TaskAssignee(task_id=tid, user_id=body.user_id, assigned_by=p.id))
            done += 1
    db.flush()
    notify(db, [body.user_id], "task_assigned", f"{done} task(s) assigned to you", "", "/my-tasks")
    audit(db, p.id, "task.bulk_assign", "task", None, f"{done} tasks assigned to {user_label(db, body.user_id)}")
    db.commit()
    return {"assigned": done}


class CommentIn(In):
    body: str


@router.post("/tasks/{tid}/comments")
def add_comment(tid: int, body: CommentIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = ensure_task_view(db, p, tid)
    if not body.body:
        raise HTTPException(422, "Empty comment")
    c = TaskComment(task_id=tid, user_id=p.id, body=body.body[:10000])
    db.add(c)
    others = (active_assignee_ids(db, tid) | {t.reviewer_id, t.assigned_by}) - {p.id, None}
    notify(db, others, "task_comment", f"Comment on {t.title}", body.body[:140], f"/tasks/{tid}")
    db.commit()
    return row_dict(c)


class AttachIn(In):
    file_ids: list[int]


@router.post("/tasks/{tid}/attachments")
def attach(tid: int, body: AttachIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = ensure_task_view(db, p, tid)
    if not (can_assign_tasks(db, p, t.project_id) or p.id in active_assignee_ids(db, tid)):
        raise HTTPException(403, "Not permitted")
    _attach_files(db, p, t, body.file_ids)
    db.commit()
    return {"ok": True}


@router.delete("/tasks/{tid}/attachments/{aid}")
def detach(tid: int, aid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = ensure_task_view(db, p, tid)
    if not can_assign_tasks(db, p, t.project_id):
        raise HTTPException(403, "Not permitted")
    a = db.get(TaskAttachment, aid)
    if not a or a.task_id != tid:
        raise HTTPException(404, "Attachment not found")
    db.delete(a)
    audit(db, p.id, "task.file_removed", "file", a.file_id, f"Removed from task #{tid}", project_id=t.project_id)
    db.commit()
    return {"ok": True}
