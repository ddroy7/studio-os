"""First-run setup wizard, login/logout, current user, password change, session management."""
from __future__ import annotations

import os
import socket
from datetime import timedelta

from fastapi import APIRouter, Response
from sqlalchemy import func, select

from ..config import APP_VERSION, get_settings
from ..models import Employee, Role, StorageRoot, User, UserSession, utcnow
from ..security.auth import SESSION_COOKIE, create_session, load_permissions, login_limiter, revoke_user_sessions
from ..security.passwords import hash_password, needs_rehash, password_problems, verify_password
from ..services.common import all_settings, set_setting
from .deps import Depends, HTTPException, In, Principal, Request, Session, audit, client_ip, current_principal, get_db

router = APIRouter(prefix="/api", tags=["auth"])


def lan_addresses() -> list[str]:
    addrs = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))  # no packets are sent for UDP connect
        addrs.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addrs.add(info[4][0])
    except OSError:
        pass
    return sorted(a for a in addrs if not a.startswith("127."))


def _set_cookie(resp: Response, token: str) -> None:
    s = get_settings()
    resp.set_cookie(SESSION_COOKIE, token, httponly=True, samesite="strict", secure=s.secure_cookies,
                    max_age=s.file.session_hours * 3600, path="/")


def me_payload(db: Session, p: Principal) -> dict:
    e = p.user.employee
    st = all_settings(db)
    return {
        "user": {"id": p.user.id, "username": p.user.username, "role": p.role, "role_name": p.user.role.name,
                 "theme": p.user.theme, "must_change_password": p.user.must_change_password,
                 "notification_prefs": p.user.notification_prefs or {}},
        "employee": {"id": e.id, "full_name": e.full_name, "preferred_name": e.preferred_name,
                     "designation": e.designation, "department_id": e.department_id} if e else None,
        "permissions": sorted(p.perms),
        "csrf_token": p.session.csrf_token if p.session else "",
        "settings": {k: st[k] for k in ("company_name", "app_name", "tagline", "brand", "currency", "timezone",
                                         "demo_mode", "demo_banner", "weekly_holidays", "work_hours")},
        "version": APP_VERSION,
    }


# ---------------------------------------------------------------- setup wizard
@router.get("/setup/status")
def setup_status(db: Session = Depends(get_db)):
    s = get_settings()
    users = db.execute(select(func.count(User.id))).scalar()
    return {"needs_setup": users == 0, "version": APP_VERSION, "data_dir": str(s.data_dir),
            "database_path": str(s.database_path), "backup_dir": str(s.backup_dir),
            "port": s.file.port, "lan_addresses": lan_addresses(), "platform": os.name,
            "demo_storage_available": demo_storage_source() is not None, "demo_pack": _pack_info()}


def _pack_info():
    from ..services.demo_pack import pack_info

    return pack_info()


def demo_storage_source():
    from ..config import bundle_root

    p = bundle_root() / "demo-storage"
    return p if p.is_dir() else None


class SetupAdmin(In):
    full_name: str
    username: str
    password: str


class SetupIn(In):
    install_mode: str  # demo|server
    admin: SetupAdmin
    company_name: str = ""  # optional; can be changed later in Settings -> Company & branding
    backup_dir: str = ""
    project_folders: list[str] = []
    lan_enabled: bool = False
    lan_confirmed: bool = False  # explicit acknowledgement that this is a private office network


@router.post("/setup/complete")
def setup_complete(body: SetupIn, request: Request, response: Response, db: Session = Depends(get_db)):
    if db.execute(select(func.count(User.id))).scalar():
        raise HTTPException(409, "Setup has already been completed")
    if body.install_mode not in {"demo", "server"}:
        raise HTTPException(422, "install_mode must be 'demo' or 'server'")
    uname = body.admin.username.lower()
    if not uname.replace(".", "").replace("_", "").replace("-", "").isalnum() or len(uname) < 3:
        raise HTTPException(422, "Username must be at least 3 letters/digits (._- allowed)")
    probs = password_problems(body.admin.password, uname)
    if probs:
        raise HTTPException(422, " ".join(probs))
    folders = []
    for f in body.project_folders:
        f = f.strip()
        if not f:
            continue
        if not os.path.isdir(f):
            raise HTTPException(422, f"Folder not found or not accessible by the server: {f}")
        folders.append(os.path.abspath(f))
    s = get_settings()
    if body.backup_dir:
        os.makedirs(body.backup_dir, exist_ok=True)
        s.file.backup_dir = body.backup_dir
    if body.lan_enabled and not body.lan_confirmed:
        raise HTTPException(422, "Confirm that this server is on a private office network before enabling LAN access")
    s.file.lan_enabled = bool(body.lan_enabled)
    s.save()

    role = db.execute(select(Role).where(Role.key == "super_admin")).scalar_one()
    user = User(username=uname, password_hash=hash_password(body.admin.password), role_id=role.id)
    db.add(user)
    db.flush()
    db.add(Employee(employee_code="EMP-0001", user_id=user.id, full_name=body.admin.full_name,
                    designation="Principal Architect" if body.install_mode == "server" else "Office Administrator",
                    work_email=""))
    for path in folders:
        db.add(StorageRoot(name=os.path.basename(path.rstrip("\\/")) or path, path=path,
                           kind="network" if path.startswith("\\\\") else "local",
                           use_watchdog=not path.startswith("\\\\")))
    if body.company_name.strip():
        set_setting(db, "company_name", body.company_name.strip()[:120])
    set_setting(db, "install_mode", body.install_mode)
    set_setting(db, "setup_complete", True)
    audit(db, user.id, "setup.complete", "system", None, f"First-run setup ({body.install_mode})", ip=client_ip(request))
    db.commit()

    demo_info = None
    if body.install_mode == "demo":
        from ..services.demo import load_demo

        demo_info = load_demo(db, user.id)
        db.commit()

    from ..storage.scanner import queue_scan

    for r in db.execute(select(StorageRoot)).scalars():
        queue_scan(r.id)
    token, _ = create_session(db, user, request)
    db.commit()
    _set_cookie(response, token)
    return {"ok": True, "demo": demo_info, "restart_required": body.lan_enabled,
            "lan_urls": [f"http://{a}:{s.file.port}" for a in lan_addresses()] if body.lan_enabled else []}


# ---------------------------------------------------------------- login
class LoginIn(In):
    username: str
    password: str


@router.post("/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = client_ip(request)
    uname = body.username.lower()
    if not (login_limiter.check(f"ip:{ip}") and login_limiter.check(f"user:{uname}")):
        raise HTTPException(429, "Too many login attempts. Please wait a few minutes and try again.")
    user = db.execute(select(User).where(User.username == uname)).scalar_one_or_none()
    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        raise HTTPException(429, "Account temporarily locked after repeated failures. Try again later.")
    if not user or not verify_password(user.password_hash, body.password) or not user.is_active:
        login_limiter.hit(f"ip:{ip}")
        login_limiter.hit(f"user:{uname}")
        if user:
            user.failed_logins += 1
            if user.failed_logins >= 10:
                user.locked_until = now + timedelta(minutes=15)
                user.failed_logins = 0
            audit(db, user.id, "auth.login_failed", "user", user.id, "Failed login", ip=ip)
            db.commit()
        raise HTTPException(401, "Invalid username or password")
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
    user.failed_logins = 0
    user.locked_until = None
    user.last_login_at = now
    login_limiter.reset(f"user:{uname}")
    token, sess = create_session(db, user, request)
    audit(db, user.id, "auth.login", "user", user.id, "Signed in", ip=ip)
    db.commit()
    _set_cookie(response, token)
    p = Principal(user=user, perms=load_permissions(db, user), session=sess)
    return me_payload(db, p)


@router.post("/auth/logout")
def logout(response: Response, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    sess = db.get(UserSession, p.session.id)
    sess.revoked = True
    db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


@router.get("/auth/me")
def me(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    return me_payload(db, p)


class PasswordIn(In):
    current_password: str
    new_password: str


@router.post("/auth/password")
def change_password(body: PasswordIn, request: Request, p: Principal = Depends(current_principal),
                    db: Session = Depends(get_db)):
    user = db.get(User, p.id)
    if not verify_password(user.password_hash, body.current_password):
        raise HTTPException(400, "Current password is incorrect")
    probs = password_problems(body.new_password, user.username)
    if probs:
        raise HTTPException(422, " ".join(probs))
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    n = revoke_user_sessions(db, user.id, except_id=p.session.id)
    audit(db, user.id, "auth.password_changed", "user", user.id, f"Password changed; {n} other session(s) revoked",
          ip=client_ip(request))
    db.commit()
    return {"ok": True, "revoked_sessions": n}


class PrefsIn(In):
    theme: str | None = None
    notification_prefs: dict | None = None


@router.patch("/auth/preferences")
def preferences(body: PrefsIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    user = db.get(User, p.id)
    if body.theme in {"light", "dark"}:
        user.theme = body.theme
    if body.notification_prefs is not None:
        user.notification_prefs = {k: bool(v) for k, v in body.notification_prefs.items()}
    db.commit()
    return {"ok": True}


@router.get("/auth/sessions")
def my_sessions(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    rows = db.execute(select(UserSession).where(UserSession.user_id == p.id, UserSession.revoked.is_(False),
                                                UserSession.expires_at > utcnow())
                      .order_by(UserSession.last_seen_at.desc())).scalars()
    return [{"id": s.id, "created_at": s.created_at.isoformat() + "Z", "last_seen_at": s.last_seen_at.isoformat() + "Z",
             "ip": s.ip, "user_agent": s.user_agent, "current": s.id == p.session.id} for s in rows]


@router.post("/auth/sessions/{sid}/revoke")
def revoke_session(sid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    s = db.get(UserSession, sid)
    if not s or s.user_id != p.id:
        raise HTTPException(404, "Session not found")
    s.revoked = True
    db.commit()
    return {"ok": True}
