"""Audit logging, notifications, settings store, time helpers, serialization."""
from __future__ import annotations

import logging
from datetime import date, datetime, timezone
from typing import Any, Iterable
from zoneinfo import ZoneInfo

from sqlalchemy import inspect as sa_inspect
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import AppSetting, AuditLog, Notification, User, utcnow

log = logging.getLogger("studioos")

DEFAULT_SETTINGS: dict[str, Any] = {
    # Neutral template defaults: each office sets its own name, tagline, colours and logo in
    # Settings -> Company & branding (see docs/BRANDING.md). No company is named in the code.
    "company_name": "Your Studio",
    "app_name": "Studio OS",
    "tagline": "People. Projects. Files.",
    "brand": {
        "primary": "#1F1F1F",
        "accent": "#5A5A5A",
        "background": "#FFFFFF",
        "surface": "#F5F5F4",
        "verified": False,
        "logo_path": "",
    },
    "timezone": "Asia/Dhaka",
    "currency": "BDT",
    "project_code_format": "PRJ-{year}-{seq:03d}",
    "drawing_name_pattern": "{project}-{discipline}-{number}-R{rev:02d}",
    "work_hours": {"start": "09:30", "end": "18:30"},
    "weekly_holidays": ["Friday"],
    "default_weekly_capacity_hours": 40,
    "deadline_warning_days": 2,
    "backup": {"daily_enabled": True, "daily_time": "02:00", "keep": 14, "last_daily": ""},
    "demo_mode": False,
    "demo_banner": "",
    "setup_complete": False,
    "install_mode": "",
    "message_retention_days": 0,
    "transmittal_seq": 0,
}


def _apply_edition_defaults() -> None:
    """A branded build (brand/edition/edition.json, made at build time) pre-sets the defaults.

    Defaults only: anything saved in Settings -> Company & branding still wins.
    """
    from ..config import EDITION, edition_logo

    if not EDITION.get("present"):
        return
    for k in ("company_name", "app_name", "tagline"):
        if EDITION.get(k):
            DEFAULT_SETTINGS[k] = str(EDITION[k])
    brand = EDITION.get("brand") or {}
    for k in ("primary", "accent", "background", "surface"):
        v = brand.get(k)
        if isinstance(v, str) and len(v) == 7 and v.startswith("#"):
            DEFAULT_SETTINGS["brand"][k] = v
    logo = edition_logo()
    if logo is not None:
        DEFAULT_SETTINGS["brand"]["logo_path"] = "logo" + logo.suffix.lower()


_apply_edition_defaults()

DISCIPLINES = ["architectural", "interior", "structural", "electrical", "mechanical", "plumbing", "landscape", "other"]
DISCIPLINE_CODES = {"architectural": "AR", "interior": "ID", "structural": "ST", "electrical": "EL",
                    "mechanical": "ME", "plumbing": "PL", "landscape": "LA", "other": "GN"}
PROJECT_TYPES = ["residential", "commercial", "interior", "institutional", "hospitality", "healthcare", "educational",
                 "landscape", "industrial", "renovation", "structural_retrofitting", "competition", "research", "other"]
PROJECT_STATUSES = ["inquiry", "proposal", "active", "on_hold", "completed", "cancelled", "archived"]
TRANSFER_PURPOSES = ["for_review", "for_information", "for_coordination", "for_approval", "for_revision",
                     "for_construction", "final_delivery"]
CONSULTANT_CATEGORIES = ["structural_engineer", "electrical_engineer", "mechanical_engineer", "plumbing_engineer",
                         "landscape_architect", "civil_engineer", "quantity_surveyor", "contractor",
                         "material_supplier", "fabricator", "photographer", "other"]
SITE_ISSUE_CATEGORIES = ["drawing_clarification", "construction_quality", "material_approval", "site_discrepancy",
                         "design_change", "consultant_coordination", "safety_concern", "other"]


# ---------------------------------------------------------------- settings
def get_setting(db: Session, key: str) -> Any:
    row = db.get(AppSetting, key)
    if row is None:
        return DEFAULT_SETTINGS.get(key)
    return row.value


def set_setting(db: Session, key: str, value: Any) -> None:
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value=value))
    else:
        row.value = value
    db.flush()


def all_settings(db: Session) -> dict[str, Any]:
    out = dict(DEFAULT_SETTINGS)
    for row in db.execute(select(AppSetting)).scalars():
        out[row.key] = row.value
    return out


# ---------------------------------------------------------------- time
def office_tz(db: Session | None = None) -> ZoneInfo:
    name = "Asia/Dhaka"
    if db is not None:
        name = get_setting(db, "timezone") or name
    try:
        return ZoneInfo(name)
    except Exception:
        return ZoneInfo("Asia/Dhaka")


def office_today(db: Session | None = None) -> date:
    return datetime.now(office_tz(db)).date()


def to_utc_naive(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


# ---------------------------------------------------------------- audit + notify
def audit(db: Session, user_id: int | None, action: str, entity_type: str = "", entity_id: int | None = None,
          summary: str = "", project_id: int | None = None, data: dict | None = None, ip: str = "") -> None:
    db.add(AuditLog(user_id=user_id, action=action, entity_type=entity_type, entity_id=entity_id,
                    summary=summary[:2000], project_id=project_id, data=data or {}, ip=ip))


NONCRITICAL_KINDS = {"new_message", "new_file", "upcoming_deadline", "file_transfer_ack"}


def notify(db: Session, user_ids: Iterable[int], kind: str, title: str, body: str = "", link: str = "",
           dedupe_key: str | None = None, critical: bool = False) -> int:
    """Create notifications, respecting per-user preferences for non-critical kinds and de-duplicating."""
    count = 0
    for uid in set(u for u in user_ids if u):
        user = db.get(User, uid)
        if not user or not user.is_active:
            continue
        prefs = user.notification_prefs or {}
        if not critical and kind in NONCRITICAL_KINDS and prefs.get(kind) is False:
            continue
        if dedupe_key:
            exists = db.execute(select(Notification.id).where(Notification.user_id == uid,
                                                              Notification.dedupe_key == dedupe_key)).first()
            if exists:
                continue
        try:
            with db.begin_nested():
                db.add(Notification(user_id=uid, kind=kind, title=title[:255], body=body, link=link,
                                    dedupe_key=dedupe_key, critical=critical))
            count += 1
        except IntegrityError:
            continue
    if count:
        from ..messaging.hub import hub  # late import to avoid cycles

        for uid in set(user_ids):
            hub.notify_user_threadsafe(uid, {"type": "notification", "title": title, "kind": kind, "link": link})
    return count


# ---------------------------------------------------------------- serialization
def iso(v: Any) -> Any:
    if isinstance(v, datetime):
        return v.isoformat() + ("Z" if v.tzinfo is None else "")
    if isinstance(v, date):
        return v.isoformat()
    return v


def row_dict(obj: Any, exclude: Iterable[str] = ()) -> dict[str, Any]:
    ex = set(exclude)
    out = {}
    for col in sa_inspect(obj).mapper.column_attrs:
        if col.key in ex:
            continue
        out[col.key] = iso(getattr(obj, col.key))
    return out


def user_label(db: Session, user_id: int | None) -> str:
    if not user_id:
        return ""
    u = db.get(User, user_id)
    if not u:
        return ""
    if u.employee:
        return u.employee.preferred_name or u.employee.full_name
    return u.username


def user_brief(db: Session, user_id: int | None) -> dict | None:
    if not user_id:
        return None
    u = db.get(User, user_id)
    if not u:
        return None
    e = u.employee
    return {"id": u.id, "username": u.username, "name": (e.preferred_name or e.full_name) if e else u.username,
            "designation": e.designation if e else "", "active": u.is_active}
