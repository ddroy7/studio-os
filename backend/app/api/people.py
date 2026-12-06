"""Users, roles, special permissions, employees (with restricted HR/salary fields), departments."""
from __future__ import annotations

import secrets
import uuid
from datetime import date
from pathlib import Path

from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select

from ..config import get_settings
from ..models import (Department, Designation, Employee, EmployeeDocument, Permission, Project, ProjectMember, Role,
                      SalaryRecord, Task, TaskAssignee, User, UserPermission)
from ..security.auth import revoke_user_sessions
from ..security.passwords import hash_password, password_problems
from ..services import search as sx
from .deps import (Depends, HTTPException, In, Principal, Request, Session, apply, audit, client_ip, current_principal,
                   get_db, get_or_404, require, require_any, row_dict)

router = APIRouter(prefix="/api", tags=["people"])

PRIVATE_FIELDS = {"personal_phone", "personal_email", "address", "emergency_contact", "hr_notes"}
PUBLIC_FIELDS = {"employee_code", "full_name", "preferred_name", "designation", "department_id", "joining_date",
                 "employment_type", "reporting_manager_id", "work_email", "phone", "skills", "software", "status",
                 "weekly_capacity_hours", "onboarding_checklist", "offboarding_checklist", "photo_path"}


def temp_password() -> str:
    return "Ds-" + "-".join(secrets.token_hex(2) for _ in range(3)) + secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ")


def role_by_key(db: Session, key: str) -> Role:
    r = db.execute(select(Role).where(Role.key == key)).scalar_one_or_none()
    if not r:
        raise HTTPException(422, f"Unknown role {key}")
    return r


def can_grant_role(p: Principal, role_key: str) -> bool:
    if p.has("users.manage"):
        return True
    return p.has("employees.manage") and role_key in {"employee", "project_manager"}


def employee_out(db: Session, e: Employee, p: Principal) -> dict:
    d = row_dict(e, exclude=PRIVATE_FIELDS)
    is_self = e.user_id == p.id
    if p.has("hr.view_private") or is_self:
        d.update({k: getattr(e, k) for k in PRIVATE_FIELDS if k != "hr_notes" or p.has("hr.view_private")})
    d["department"] = e.department.name if e.department else ""
    if e.user:
        d["user"] = {"id": e.user.id, "username": e.user.username, "role": e.user.role.key,
                     "role_name": e.user.role.name, "active": e.user.is_active}
    else:
        d["user"] = None
    if e.reporting_manager_id:
        m = db.get(Employee, e.reporting_manager_id)
        d["reporting_manager"] = m.full_name if m else ""
    return d


# ---------------------------------------------------------------- roles & permissions
@router.get("/roles")
def roles(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    from ..security.rbac import ROLES

    return [{"key": r.key, "name": r.name, "rank": r.rank, "permissions": sorted(ROLES.get(r.key, {}).get("perms", []))}
            for r in db.execute(select(Role).order_by(Role.rank.desc())).scalars()]


@router.get("/permissions")
def permissions(p: Principal = Depends(require("permissions.manage")), db: Session = Depends(get_db)):
    return [{"key": x.key, "description": x.description} for x in db.execute(select(Permission)).scalars()]


@router.get("/users")
def list_users(p: Principal = Depends(require_any("users.manage", "employees.manage")), db: Session = Depends(get_db)):
    out = []
    for u in db.execute(select(User).order_by(User.username)).scalars():
        extra = db.execute(select(Permission.key).join(UserPermission, UserPermission.permission_id == Permission.id)
                           .where(UserPermission.user_id == u.id)).scalars().all()
        out.append({"id": u.id, "username": u.username, "role": u.role.key, "role_name": u.role.name,
                    "active": u.is_active, "last_login_at": u.last_login_at.isoformat() + "Z" if u.last_login_at else None,
                    "name": u.employee.full_name if u.employee else u.username, "employee_id": u.employee.id if u.employee else None,
                    "extra_permissions": extra, "is_demo": u.is_demo, "locked": bool(u.locked_until)})
    return out


@router.get("/users/directory")
def user_directory(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Minimal list of active colleagues for pickers (names and designations only)."""
    rows = db.execute(select(User).where(User.is_active.is_(True))).scalars()
    return [{"id": u.id, "name": (u.employee.preferred_name or u.employee.full_name) if u.employee else u.username,
             "designation": u.employee.designation if u.employee else "", "role": u.role.key,
             "department_id": u.employee.department_id if u.employee else None} for u in rows]


class RoleIn(In):
    role: str


@router.patch("/users/{uid}/role")
def set_role(uid: int, body: RoleIn, request: Request, p: Principal = Depends(require("users.manage")),
             db: Session = Depends(get_db)):
    u = get_or_404(db, User, uid, "User")
    if u.id == p.id:
        raise HTTPException(400, "You cannot change your own role")
    if u.role.key == "super_admin" and body.role != "super_admin":
        others = db.execute(select(func.count(User.id)).join(Role).where(Role.key == "super_admin", User.is_active.is_(True))).scalar()
        if others <= 1:
            raise HTTPException(400, "At least one active Super Administrator is required")
    u.role_id = role_by_key(db, body.role).id
    revoke_user_sessions(db, u.id)
    audit(db, p.id, "user.role", "user", u.id, f"Role set to {body.role}", ip=client_ip(request))
    db.commit()
    return {"ok": True}


class ActiveIn(In):
    active: bool


@router.post("/users/{uid}/active")
def set_active(uid: int, body: ActiveIn, request: Request,
               p: Principal = Depends(require_any("users.manage", "employees.manage")), db: Session = Depends(get_db)):
    u = get_or_404(db, User, uid, "User")
    if not can_grant_role(p, u.role.key):
        raise HTTPException(403, "Not permitted for this account")
    if u.id == p.id:
        raise HTTPException(400, "You cannot deactivate your own account")
    u.is_active = body.active
    n = revoke_user_sessions(db, u.id) if not body.active else 0
    audit(db, p.id, "user.activate" if body.active else "user.deactivate", "user", u.id,
          f"{u.username} {'activated' if body.active else 'deactivated'}; {n} session(s) revoked", ip=client_ip(request))
    db.commit()
    return {"ok": True}


@router.post("/users/{uid}/reset-password")
def reset_password(uid: int, request: Request, p: Principal = Depends(require_any("users.manage", "employees.manage")),
                   db: Session = Depends(get_db)):
    u = get_or_404(db, User, uid, "User")
    if not can_grant_role(p, u.role.key):
        raise HTTPException(403, "Not permitted for this account")
    pw = temp_password()
    u.password_hash = hash_password(pw)
    u.must_change_password = True
    u.locked_until = None
    revoke_user_sessions(db, u.id)
    audit(db, p.id, "user.password_reset", "user", u.id, f"Temporary password issued for {u.username}", ip=client_ip(request))
    db.commit()
    return {"temporary_password": pw, "note": "Shown once. The user must change it at next sign-in."}


@router.post("/users/{uid}/revoke-sessions")
def admin_revoke(uid: int, p: Principal = Depends(require("users.manage")), db: Session = Depends(get_db)):
    n = revoke_user_sessions(db, uid)
    audit(db, p.id, "user.sessions_revoked", "user", uid, f"{n} session(s) revoked")
    db.commit()
    return {"revoked": n}


class UserPermsIn(In):
    permissions: list[str]


@router.put("/users/{uid}/permissions")
def set_user_permissions(uid: int, body: UserPermsIn, p: Principal = Depends(require("permissions.manage")),
                         db: Session = Depends(get_db)):
    get_or_404(db, User, uid, "User")
    allowed = {"hr.view_private", "salary.view", "salary.manage", "finance.view", "clients.view", "leave.approve",
               "timesheets.approve", "transmittals.approve", "announcements.post", "reports.view", "attendance.view_all",
               "employees.manage", "storage.manage", "files.admin", "backup.manage"}
    bad = set(body.permissions) - allowed
    if bad:
        raise HTTPException(422, f"Cannot grant individually: {', '.join(sorted(bad))}")
    db.query(UserPermission).filter(UserPermission.user_id == uid).delete()
    for key in body.permissions:
        perm = db.execute(select(Permission).where(Permission.key == key)).scalar_one()
        db.add(UserPermission(user_id=uid, permission_id=perm.id))
    audit(db, p.id, "user.permissions", "user", uid, "Special permissions: " + ", ".join(body.permissions))
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- employees
@router.get("/employees")
def list_employees(status: str = "", department_id: int | None = None, p: Principal = Depends(current_principal),
                   db: Session = Depends(get_db)):
    q = select(Employee).order_by(Employee.full_name)
    if status:
        q = q.where(Employee.status == status)
    if department_id:
        q = q.where(Employee.department_id == department_id)
    out = []
    for e in db.execute(q).scalars():
        d = employee_out(db, e, p)
        if e.user_id:
            d["project_count"] = db.execute(select(func.count(ProjectMember.id)).where(ProjectMember.user_id == e.user_id)).scalar()
            d["active_tasks"] = db.execute(select(func.count(Task.id)).join(TaskAssignee, TaskAssignee.task_id == Task.id)
                                           .where(TaskAssignee.user_id == e.user_id, TaskAssignee.active.is_(True),
                                                  Task.status.notin_(["completed", "cancelled", "approved"]))).scalar()
        out.append(d)
    return out


@router.get("/employees/{eid}")
def get_employee(eid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    e = get_or_404(db, Employee, eid, "Employee")
    d = employee_out(db, e, p)
    if e.user_id:
        rows = db.execute(select(Project, ProjectMember).join(ProjectMember, ProjectMember.project_id == Project.id)
                          .where(ProjectMember.user_id == e.user_id)).all()
        from ..services.access import visible_project_ids

        vis = visible_project_ids(db, p)
        d["projects"] = [{"id": pr.id, "code": pr.code, "name": pr.name, "role": m.project_role, "status": pr.status}
                         for pr, m in rows if vis is None or pr.id in vis]
    is_self = e.user_id == p.id
    if p.has("salary.view"):  # salary access is a separate permission, not implied by HR or self
        d["salary"] = [row_dict(s) for s in db.execute(select(SalaryRecord).where(SalaryRecord.employee_id == e.id)
                                                       .order_by(SalaryRecord.effective_date.desc())).scalars()]
    if p.has("hr.view_private") or is_self:
        d["documents"] = [row_dict(x, exclude={"stored_path"}) for x in db.execute(
            select(EmployeeDocument).where(EmployeeDocument.employee_id == e.id)).scalars()]
    d["can_edit"] = p.has("employees.manage")
    d["can_view_private"] = p.has("hr.view_private") or is_self
    return d


class AccountIn(In):
    username: str
    role: str = "employee"


class EmployeeIn(In):
    full_name: str | None = None
    preferred_name: str | None = None
    designation: str | None = None
    department_id: int | None = None
    joining_date: date | None = None
    employment_type: str | None = None
    reporting_manager_id: int | None = None
    work_email: str | None = None
    phone: str | None = None
    skills: list[str] | None = None
    software: list[str] | None = None
    status: str | None = None
    weekly_capacity_hours: float | None = None
    onboarding_checklist: list[dict] | None = None
    offboarding_checklist: list[dict] | None = None
    personal_phone: str | None = None
    personal_email: str | None = None
    address: str | None = None
    emergency_contact: str | None = None
    hr_notes: str | None = None
    account: AccountIn | None = None


EMP_TYPES = {"full_time", "part_time", "contractual", "temporary", "intern"}


def _validate_emp(data: dict) -> None:
    if data.get("employment_type") and data["employment_type"] not in EMP_TYPES:
        raise HTTPException(422, "Invalid employment type")


@router.post("/employees")
def create_employee(body: EmployeeIn, request: Request, p: Principal = Depends(require("employees.manage")),
                    db: Session = Depends(get_db)):
    if not body.full_name:
        raise HTTPException(422, "Full name is required")
    data = body.model_dump(exclude_unset=True, exclude={"account"})
    _validate_emp(data)
    if (set(data) & PRIVATE_FIELDS) and not p.has("hr.view_private"):
        raise HTTPException(403, "Restricted HR fields require HR permission")
    n = db.execute(select(func.count(Employee.id))).scalar() + 1
    code = f"EMP-{n:04d}"
    while db.execute(select(Employee.id).where(Employee.employee_code == code)).first():
        n += 1
        code = f"EMP-{n:04d}"
    e = Employee(employee_code=code)
    apply(e, data)
    if not e.onboarding_checklist:
        e.onboarding_checklist = [{"text": t, "done": False} for t in (
            "Create user account", "Assign workstation and software", "Share office policies",
            "Add to project teams", "Configure project folder access")]
    db.add(e)
    db.flush()
    temp = None
    if body.account:
        uname = body.account.username.lower().strip()
        if not can_grant_role(p, body.account.role):
            raise HTTPException(403, "You cannot grant this role")
        if db.execute(select(User.id).where(User.username == uname)).first():
            raise HTTPException(409, "Username already exists")
        temp = temp_password()
        u = User(username=uname, password_hash=hash_password(temp), role_id=role_by_key(db, body.account.role).id,
                 must_change_password=True)
        db.add(u)
        db.flush()
        e.user_id = u.id
    sx.index_employee(db, e)
    audit(db, p.id, "employee.create", "employee", e.id, f"Created employee {e.full_name}", ip=client_ip(request))
    db.commit()
    return {"id": e.id, "employee_code": e.employee_code, "user_id": e.user_id, "temporary_password": temp}


@router.patch("/employees/{eid}")
def update_employee(eid: int, body: EmployeeIn, request: Request, p: Principal = Depends(require("employees.manage")),
                    db: Session = Depends(get_db)):
    e = get_or_404(db, Employee, eid, "Employee")
    data = body.model_dump(exclude_unset=True, exclude={"account"})
    _validate_emp(data)
    if (set(data) & PRIVATE_FIELDS) and not p.has("hr.view_private"):
        raise HTTPException(403, "Restricted HR fields require HR permission")
    changed = apply(e, data)
    if body.account and not e.user_id:
        uname = body.account.username.lower().strip()
        if not can_grant_role(p, body.account.role):
            raise HTTPException(403, "You cannot grant this role")
        if db.execute(select(User.id).where(User.username == uname)).first():
            raise HTTPException(409, "Username already exists")
        temp = temp_password()
        u = User(username=uname, password_hash=hash_password(temp), role_id=role_by_key(db, body.account.role).id,
                 must_change_password=True)
        db.add(u)
        db.flush()
        e.user_id = u.id
        changed.append("account")
    else:
        temp = None
    sx.index_employee(db, e)
    audit(db, p.id, "employee.update", "employee", e.id, f"Updated {e.full_name}: {', '.join(changed)}", ip=client_ip(request))
    db.commit()
    return {"ok": True, "temporary_password": temp}


class SalaryIn(In):
    effective_date: date
    monthly_amount: float
    currency: str = "BDT"
    note: str = ""


@router.post("/employees/{eid}/salary")
def add_salary(eid: int, body: SalaryIn, p: Principal = Depends(require("salary.manage")), db: Session = Depends(get_db)):
    get_or_404(db, Employee, eid, "Employee")
    if body.monthly_amount < 0:
        raise HTTPException(422, "Amount must be positive")
    s = SalaryRecord(employee_id=eid, **body.model_dump())
    db.add(s)
    audit(db, p.id, "salary.add", "employee", eid, "Salary record added")
    db.commit()
    return row_dict(s)


@router.post("/employees/{eid}/documents")
async def upload_employee_doc(eid: int, title: str = Form(...), file: UploadFile = File(...),
                              p: Principal = Depends(require("hr.view_private")), db: Session = Depends(get_db)):
    get_or_404(db, Employee, eid, "Employee")
    s = get_settings()
    dest_dir = s.uploads_dir / "hr" / str(eid)
    dest_dir.mkdir(parents=True, exist_ok=True)
    stored = dest_dir / f"{uuid.uuid4().hex}.bin"
    size = 0
    limit = s.file.max_upload_mb * 1024 * 1024
    with open(stored, "wb") as fh:
        while chunk := await file.read(1 << 20):
            size += len(chunk)
            if size > limit:
                fh.close()
                stored.unlink(missing_ok=True)
                raise HTTPException(413, "File too large")
            fh.write(chunk)
    doc = EmployeeDocument(employee_id=eid, title=title, stored_path=str(stored.relative_to(s.data_dir)),
                           original_name=Path(file.filename or "document").name, size=size, uploaded_by=p.id)
    db.add(doc)
    audit(db, p.id, "employee.document", "employee", eid, f"Uploaded HR document {title}")
    db.commit()
    return {"id": doc.id}


@router.get("/employees/{eid}/documents/{did}")
def download_employee_doc(eid: int, did: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    e = get_or_404(db, Employee, eid, "Employee")
    if not (p.has("hr.view_private") or e.user_id == p.id):
        raise HTTPException(404, "Not found")
    doc = db.get(EmployeeDocument, did)
    if not doc or doc.employee_id != eid:
        raise HTTPException(404, "Not found")
    path = get_settings().data_dir / doc.stored_path
    return FileResponse(path, filename=doc.original_name, media_type="application/octet-stream")


# ---------------------------------------------------------------- departments / designations
class NameIn(In):
    name: str
    description: str = ""


@router.get("/departments")
def departments(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    return [row_dict(d) for d in db.execute(select(Department).order_by(Department.name)).scalars()]


@router.post("/departments")
def create_department(body: NameIn, p: Principal = Depends(require("employees.manage")), db: Session = Depends(get_db)):
    if db.execute(select(Department.id).where(Department.name == body.name)).first():
        raise HTTPException(409, "Department exists")
    d = Department(name=body.name, description=body.description)
    db.add(d)
    db.commit()
    return row_dict(d)


@router.get("/designations")
def designations(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    return [d.name for d in db.execute(select(Designation).order_by(Designation.sort_order)).scalars()]


@router.post("/designations")
def add_designation(body: NameIn, p: Principal = Depends(require("employees.manage")), db: Session = Depends(get_db)):
    if not db.execute(select(Designation.id).where(Designation.name == body.name)).first():
        n = db.execute(select(func.count(Designation.id))).scalar()
        db.add(Designation(name=body.name, sort_order=n))
        db.commit()
    return {"ok": True}
