"""Database migration on startup + idempotent reference data (roles, permissions, templates)."""
from __future__ import annotations

import logging
import sqlite3
from datetime import datetime
from pathlib import Path

from sqlalchemy import select

from ..config import bundle_root, get_settings
from ..db import session_scope
from ..models import Designation, LeavePolicy, Permission, ProjectTemplate, Role, RolePermission
from ..security.rbac import DEFAULT_DESIGNATIONS, PERMISSIONS, ROLES

log = logging.getLogger("studioos.bootstrap")

TEMPLATES = {
    "standard": ("Standard architectural project", [
        "Client inquiry", "Proposal and agreement", "Site survey and documentation", "Research and programming",
        "Concept design", "Schematic design", "Design development", "Client approval*",
        "Authority submission (where applicable)", "Construction documentation", "Structural and MEP coordination",
        "Tender and procurement", "Construction supervision", "Handover", "Archive"]),
    "interior": ("Interior design", [
        "Client brief", "Existing site measurement", "Concept and mood board", "Space planning", "Material selection",
        "3D visualization", "Client approval*", "Working drawings", "BOQ and procurement", "Site execution",
        "Final inspection", "Handover and photography"]),
    "renovation": ("Renovation", [
        "Existing building survey", "Condition assessment", "Structural consultant coordination", "Design proposal",
        "Client approval*", "Demolition and retention plans", "Construction drawings", "Retrofitting coordination",
        "Site execution", "Final inspection", "Handover"]),
    "competition": ("Competition", [
        "Competition brief", "Eligibility and requirements", "Site and context research", "Concept development",
        "Drawings and models", "Visualization", "Presentation boards", "Internal review*", "Submission", "Archive"]),
}

DEFAULT_LEAVE = [
    # Placeholders only: the office must configure its own entitlements (no statutory rules hard-coded).
    ("Casual leave", 0), ("Sick leave", 0), ("Annual leave", 0), ("Unpaid leave", 0),
]


def alembic_config():
    from alembic.config import Config

    root = bundle_root() / "backend"
    cfg = Config()
    cfg.set_main_option("script_location", str(root / "migrations"))
    cfg.set_main_option("sqlalchemy.url", get_settings().database_url)
    return cfg


def current_revision(db_path: Path) -> str | None:
    if not db_path.exists():
        return None
    con = sqlite3.connect(db_path.as_posix())
    try:
        row = con.execute("SELECT version_num FROM alembic_version").fetchone()
        return row[0] if row else None
    except sqlite3.Error:
        return None
    finally:
        con.close()


def head_revision() -> str:
    from alembic.script import ScriptDirectory

    return ScriptDirectory.from_config(alembic_config()).get_current_head()


def migrate() -> dict:
    """Upgrade to head. If an existing database needs migrating, take a verified backup first."""
    from alembic import command

    s = get_settings()
    cur = current_revision(s.database_path)
    head = head_revision()
    backup_path = None
    if cur and cur != head:
        dest = s.backup_dir / f"studioos-pre_update-{cur}-{datetime.now():%Y%m%d-%H%M%S}.sqlite3"
        src = sqlite3.connect(s.database_path.as_posix())
        dst = sqlite3.connect(dest.as_posix())
        with dst:
            src.backup(dst)
        src.close()
        dst.close()
        ok = sqlite3.connect(dest.as_posix()).execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        if not ok:
            raise RuntimeError("Pre-update backup failed verification; migration aborted.")
        backup_path = str(dest)
        log.info("pre-update backup %s", dest)
    if cur != head:
        command.upgrade(alembic_config(), "head")
    return {"from": cur, "to": head, "backup": backup_path}


def seed_reference_data() -> None:
    with session_scope() as db:
        perms = {p.key: p for p in db.execute(select(Permission)).scalars()}
        for key, desc in PERMISSIONS.items():
            if key not in perms:
                perms[key] = Permission(key=key, description=desc)
                db.add(perms[key])
        db.flush()
        for rkey, spec in ROLES.items():
            role = db.execute(select(Role).where(Role.key == rkey)).scalar_one_or_none()
            if role is None:
                role = Role(key=rkey, name=spec["name"], rank=spec["rank"])
                db.add(role)
                db.flush()
                for pk in spec["perms"]:
                    db.add(RolePermission(role_id=role.id, permission_id=perms[pk].id))
            elif rkey == "super_admin":
                have = set(db.execute(select(RolePermission.permission_id).where(RolePermission.role_id == role.id)).scalars())
                for pk in PERMISSIONS:
                    if perms[pk].id not in have:
                        db.add(RolePermission(role_id=role.id, permission_id=perms[pk].id))
        if not db.execute(select(Designation.id)).first():
            for i, d in enumerate(DEFAULT_DESIGNATIONS):
                db.add(Designation(name=d, sort_order=i))
        for key, (name, phases) in TEMPLATES.items():
            if not db.execute(select(ProjectTemplate).where(ProjectTemplate.key == key)).scalar_one_or_none():
                db.add(ProjectTemplate(key=key, name=name, is_builtin=True, phases=[
                    {"name": ph.rstrip("*"), "requires_approval": ph.endswith("*"), "deliverables": []} for ph in phases]))
        if not db.execute(select(LeavePolicy.id)).first():
            for cat, days in DEFAULT_LEAVE:
                db.add(LeavePolicy(category=cat, annual_days=days,
                                   notes="Configure entitlement according to office policy."))
