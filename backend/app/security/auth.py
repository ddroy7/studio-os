"""Server-side sessions, CSRF protection, login rate limiting and request principal."""
from __future__ import annotations

import hashlib
import secrets
import threading
import time
from dataclasses import dataclass, field
from datetime import timedelta

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import Permission, RolePermission, User, UserPermission, UserSession, utcnow

SESSION_COOKIE = "studioos_session"
CSRF_HEADER = "x-csrf-token"
PASSWORD_CHANGE_ALLOWED = {"/api/auth/me", "/api/auth/password", "/api/auth/logout", "/api/auth/sessions", "/api/meta", "/api/notifications"}
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@dataclass
class Principal:
    user: User
    perms: set[str] = field(default_factory=set)
    session: UserSession | None = None

    @property
    def id(self) -> int:
        return self.user.id

    @property
    def role(self) -> str:
        return self.user.role.key

    def has(self, perm: str) -> bool:
        return perm in self.perms

    @property
    def is_super(self) -> bool:
        return self.role == "super_admin"


def load_permissions(db: Session, user: User) -> set[str]:
    rows = db.execute(
        select(Permission.key).join(RolePermission, RolePermission.permission_id == Permission.id)
        .where(RolePermission.role_id == user.role_id)
    ).scalars().all()
    extra = db.execute(
        select(Permission.key).join(UserPermission, UserPermission.permission_id == Permission.id)
        .where(UserPermission.user_id == user.id)
    ).scalars().all()
    return set(rows) | set(extra)


def create_session(db: Session, user: User, request: Request | None) -> tuple[str, UserSession]:
    token = secrets.token_urlsafe(32)
    hours = get_settings().file.session_hours
    sess = UserSession(
        token_hash=_hash_token(token),
        csrf_token=secrets.token_urlsafe(32),
        user_id=user.id,
        expires_at=utcnow() + timedelta(hours=hours),
        ip=(request.client.host if request and request.client else "")[:64],
        user_agent=(request.headers.get("user-agent", "") if request else "")[:255],
    )
    db.add(sess)
    db.flush()
    return token, sess


def resolve_session(db: Session, token: str | None) -> Principal | None:
    if not token:
        return None
    sess = db.execute(select(UserSession).where(UserSession.token_hash == _hash_token(token))).scalar_one_or_none()
    if not sess or sess.revoked or sess.expires_at < utcnow():
        return None
    user = db.get(User, sess.user_id)
    if not user or not user.is_active:
        return None
    now = utcnow()
    if (now - sess.last_seen_at).total_seconds() > 60:
        sess.last_seen_at = now
        db.commit()
    return Principal(user=user, perms=load_permissions(db, user), session=sess)


def revoke_user_sessions(db: Session, user_id: int, except_id: int | None = None) -> int:
    n = 0
    for s in db.execute(select(UserSession).where(UserSession.user_id == user_id, UserSession.revoked.is_(False))).scalars():
        if s.id != except_id:
            s.revoked = True
            n += 1
    return n


def current_principal(request: Request, db: Session = Depends(get_db)) -> Principal:
    p = resolve_session(db, request.cookies.get(SESSION_COOKIE))
    if p is None:
        raise HTTPException(401, "Not authenticated")
    if request.method not in SAFE_METHODS:
        sent = request.headers.get(CSRF_HEADER, "")
        if not sent or not secrets.compare_digest(sent, p.session.csrf_token):
            raise HTTPException(403, "CSRF token missing or invalid")
    if p.user.must_change_password and request.url.path not in PASSWORD_CHANGE_ALLOWED:
        # temporary/reset passwords must be replaced before any other use of the API
        raise HTTPException(403, "Password change required")
    request.state.principal = p
    return p


def require(*perms: str):
    """Dependency factory: principal must hold ALL given permissions."""

    def dep(p: Principal = Depends(current_principal)) -> Principal:
        missing = [x for x in perms if not p.has(x)]
        if missing:
            raise HTTPException(403, f"Missing permission: {', '.join(missing)}")
        return p

    return dep


def require_any(*perms: str):
    def dep(p: Principal = Depends(current_principal)) -> Principal:
        if not any(p.has(x) for x in perms):
            raise HTTPException(403, "Not permitted")
        return p

    return dep


class RateLimiter:
    """Sliding-window limiter for login attempts (per IP and per username)."""

    def __init__(self, max_attempts: int = 8, window_seconds: int = 300):
        self.max = max_attempts
        self.window = window_seconds
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            hits = [t for t in self._hits.get(key, []) if now - t < self.window]
            self._hits[key] = hits
            return len(hits) < self.max

    def hit(self, key: str) -> None:
        with self._lock:
            self._hits.setdefault(key, []).append(time.monotonic())

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)


login_limiter = RateLimiter()
