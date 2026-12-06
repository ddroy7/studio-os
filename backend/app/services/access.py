"""Project-level and file-level authorization. Every protected endpoint goes through here."""
from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (ChatMember, Employee, FilePermission, FileRecord, Project, ProjectFolderMapping, ProjectMember,
                      Task, TaskAssignee, TaskAttachment, TransferAttachment, TransferRecipient)
from ..security.auth import Principal
from ..security.rbac import FILE_ACTIONS


# ---------------------------------------------------------------- projects
def project_role(db: Session, p: Principal, project_id: int) -> str | None:
    m = db.execute(select(ProjectMember).where(ProjectMember.project_id == project_id,
                                               ProjectMember.user_id == p.id)).scalar_one_or_none()
    if m:
        return m.project_role
    proj = db.get(Project, project_id)
    if proj and proj.manager_id == p.id:
        return "manager"
    return None


def visible_project_ids(db: Session, p: Principal) -> set[int] | None:
    """None means 'all projects'."""
    if p.has("projects.view_all"):
        return None
    ids = set(db.execute(select(ProjectMember.project_id).where(ProjectMember.user_id == p.id)).scalars())
    ids |= set(db.execute(select(Project.id).where(Project.manager_id == p.id)).scalars())
    return ids


def can_view_project(db: Session, p: Principal, project_id: int) -> bool:
    ids = visible_project_ids(db, p)
    return ids is None or project_id in ids


def can_manage_project(db: Session, p: Principal, project_id: int) -> bool:
    if p.has("projects.manage_all"):
        return True
    return project_role(db, p, project_id) == "manager"


def can_assign_tasks(db: Session, p: Principal, project_id: int) -> bool:
    if p.has("tasks.manage_all"):
        return True
    return project_role(db, p, project_id) in {"manager", "architect"} and p.role in {"project_manager", "admin", "super_admin"}


def can_approve_in_project(db: Session, p: Principal, project_id: int) -> bool:
    if p.has("tasks.approve_all"):
        return True
    m = db.execute(select(ProjectMember).where(ProjectMember.project_id == project_id,
                                               ProjectMember.user_id == p.id)).scalar_one_or_none()
    if m and (m.project_role == "manager" or m.can_approve):
        return True
    proj = db.get(Project, project_id)
    return bool(proj and proj.manager_id == p.id)


def ensure_project_view(db: Session, p: Principal, project_id: int) -> Project:
    proj = db.get(Project, project_id)
    if not proj or not can_view_project(db, p, project_id):
        raise HTTPException(404, "Project not found")  # 404 avoids confirming existence
    return proj


def ensure_project_manage(db: Session, p: Principal, project_id: int) -> Project:
    proj = ensure_project_view(db, p, project_id)
    if not can_manage_project(db, p, project_id):
        raise HTTPException(403, "You cannot manage this project")
    return proj


# ---------------------------------------------------------------- tasks
def active_assignee_ids(db: Session, task_id: int) -> set[int]:
    return set(db.execute(select(TaskAssignee.user_id).where(TaskAssignee.task_id == task_id,
                                                             TaskAssignee.active.is_(True))).scalars())


def can_view_task(db: Session, p: Principal, task: Task) -> bool:
    if p.has("tasks.manage_all") or p.has("projects.view_all"):
        return True
    if p.id in active_assignee_ids(db, task.id) or task.reviewer_id == p.id or task.assigned_by == p.id:
        return True
    return project_role(db, p, task.project_id) in {"manager", "architect"}


def ensure_task_view(db: Session, p: Principal, task_id: int) -> Task:
    t = db.get(Task, task_id)
    if not t or not can_view_task(db, p, t):
        raise HTTPException(404, "Task not found")
    return t


# ---------------------------------------------------------------- files
def _ancestors(rel_path: str) -> list[str]:
    """'a/b/c.pdf' -> ['', 'a', 'a/b', 'a/b/c.pdf']"""
    parts = [x for x in rel_path.split("/") if x]
    out = [""]
    for i in range(len(parts)):
        out.append("/".join(parts[: i + 1]))
    return out


class FileAccess:
    """Computes effective file permissions for one principal; caches per-request lookups."""

    def __init__(self, db: Session, p: Principal):
        self.db = db
        self.p = p
        self.admin = p.has("files.admin")
        self._proj_roles: dict[int, str] | None = None
        self._dept_id: int | None | bool = False
        self._grants_by_root: dict[int, list[FilePermission]] = {}
        self._task_files: set[int] | None = None
        self._transfer_files: set[int] | None = None

    # principal facts -------------------------------------------------
    @property
    def proj_roles(self) -> dict[int, str]:
        if self._proj_roles is None:
            rows = self.db.execute(select(ProjectMember.project_id, ProjectMember.project_role)
                                   .where(ProjectMember.user_id == self.p.id)).all()
            self._proj_roles = {pid: role for pid, role in rows}
            for pid in self.db.execute(select(Project.id).where(Project.manager_id == self.p.id)).scalars():
                self._proj_roles[pid] = "manager"
        return self._proj_roles

    @property
    def dept_id(self) -> int | None:
        if self._dept_id is False:
            self._dept_id = self.db.execute(select(Employee.department_id).where(Employee.user_id == self.p.id)).scalar()
        return self._dept_id  # type: ignore[return-value]

    def grants(self, root_id: int) -> list[FilePermission]:
        if root_id not in self._grants_by_root:
            self._grants_by_root[root_id] = list(self.db.execute(
                select(FilePermission).where(FilePermission.storage_root_id == root_id)).scalars())
        return self._grants_by_root[root_id]

    def _applies(self, g: FilePermission) -> bool:
        t = g.principal_type
        if t == "user":
            return g.principal_id == self.p.id
        if t == "project_team":
            return g.principal_id in self.proj_roles
        if t == "project_role":
            return self.proj_roles.get(g.principal_id or -1) == g.principal_value
        if t == "department":
            return self.dept_id is not None and g.principal_id == self.dept_id
        if t == "role":
            return g.principal_value == self.p.role
        return False

    @property
    def task_file_ids(self) -> set[int]:
        """Files attached to tasks currently assigned to (or reviewed by) the user."""
        if self._task_files is None:
            q = (select(TaskAttachment.file_id).join(Task, Task.id == TaskAttachment.task_id)
                 .join(TaskAssignee, TaskAssignee.task_id == Task.id)
                 .where(TaskAssignee.user_id == self.p.id, TaskAssignee.active.is_(True),
                        TaskAttachment.grants_access.is_(True),
                        Task.status.notin_(["completed", "cancelled"])))
            ids = set(self.db.execute(q).scalars())
            ids |= set(self.db.execute(select(TaskAttachment.file_id).join(Task, Task.id == TaskAttachment.task_id)
                                       .where(Task.reviewer_id == self.p.id)).scalars())
            self._task_files = ids
        return self._task_files

    # main check ------------------------------------------------------
    def actions_for(self, f: FileRecord) -> set[str]:
        if self.admin:
            return set(FILE_ACTIONS)
        allowed: set[str] = set()
        denied: set[str] = set()
        anc = set(_ancestors(f.rel_path))
        for g in self.grants(f.storage_root_id):
            if g.rel_path not in anc:
                continue
            if not g.is_folder and g.rel_path != f.rel_path:
                continue
            if not self._applies(g):
                continue
            acts = set(g.actions or [])
            if "manage" in acts:
                acts = set(FILE_ACTIONS)
            (denied if g.effect == "deny" else allowed).update(acts)
        # project managers of the mapped project may manage that project's files
        if f.project_id and self.proj_roles.get(f.project_id) == "manager":
            allowed.update(FILE_ACTIONS)
        if f.id in self.task_file_ids:
            allowed.update({"view", "preview", "download", "revise"})
        if allowed:
            allowed.add("view")
        # explicit restrictions override broader grants (incl. task / manager grants)
        if "view" in denied:
            return set()
        return allowed - denied

    def can(self, f: FileRecord, action: str) -> bool:
        return action in self.actions_for(f)

    def filter(self, files: list[FileRecord], action: str = "view") -> list[FileRecord]:
        return [f for f in files if self.can(f, action)]


def ensure_file(db: Session, p: Principal, file_id: int, action: str = "view") -> FileRecord:
    f = db.get(FileRecord, file_id)
    if not f:
        raise HTTPException(404, "File not found")
    fa = FileAccess(db, p)
    acts = fa.actions_for(f)
    if "view" not in acts:
        raise HTTPException(404, "File not found")  # do not reveal existence
    if action not in acts:
        raise HTTPException(403, f"You do not have '{action}' permission for this file")
    return f


def user_can_file(db: Session, user_id: int, f: FileRecord, action: str) -> bool:
    from ..models import User
    from ..security.auth import load_permissions

    u = db.get(User, user_id)
    if not u or not u.is_active:
        return False
    return FileAccess(db, Principal(user=u, perms=load_permissions(db, u))).can(f, action)


def is_channel_member(db: Session, user_id: int, channel_id: int) -> bool:
    return db.execute(select(ChatMember.id).where(ChatMember.channel_id == channel_id,
                                                  ChatMember.user_id == user_id)).first() is not None


def transfer_file_visible(db: Session, user_id: int, file_id: int) -> bool:
    """A transfer recipient may see attachment *metadata* (name/size) — not contents — of a transfer."""
    q = (select(TransferAttachment.id).join(TransferRecipient, TransferRecipient.transfer_id == TransferAttachment.transfer_id)
         .where(TransferRecipient.user_id == user_id, TransferAttachment.file_id == file_id))
    return db.execute(q).first() is not None


def project_folder_paths(db: Session, project_id: int) -> list[ProjectFolderMapping]:
    return list(db.execute(select(ProjectFolderMapping).where(ProjectFolderMapping.project_id == project_id,
                                                              ProjectFolderMapping.status == "approved")).scalars())
