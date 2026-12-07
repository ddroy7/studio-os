"""Consistent SQLite backups via the online backup API.

These back up the *database* (records, file index, messages, settings). They do NOT back up the
architectural project files themselves — those need a separate file-level backup (see docs).
"""
from __future__ import annotations

import hashlib
import secrets
import shutil
import sqlite3
import tempfile
from datetime import datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import BackupRecord, utcnow

KEY_TABLES = ["users", "employees", "projects", "tasks", "clients", "file_records", "project_folder_mappings",
              "chat_messages", "attendance", "leave_requests", "timesheets", "file_permissions", "audit_logs"]


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def integrity_check(path: Path) -> tuple[bool, str]:
    con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    try:
        res = con.execute("PRAGMA integrity_check").fetchone()[0]
        return res == "ok", res
    finally:
        con.close()


def table_counts(path: Path) -> dict[str, int]:
    con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    try:
        out = {}
        for t in KEY_TABLES:
            try:
                out[t] = con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]  # table names are constants
            except sqlite3.Error:
                out[t] = -1
        try:
            out["schema_version"] = con.execute("SELECT version_num FROM alembic_version").fetchone()[0]
        except sqlite3.Error:
            out["schema_version"] = "unknown"
        return out
    finally:
        con.close()


def create_backup(db: Session, kind: str = "manual", user_id: int | None = None) -> BackupRecord:
    s = get_settings()
    dest_dir = s.backup_dir
    dest_dir.mkdir(parents=True, exist_ok=True)
    name = f"studioos-{kind}-{datetime.now():%Y%m%d-%H%M%S}-{secrets.token_hex(3)}.sqlite3"
    dest = dest_dir / name
    rec = BackupRecord(kind=kind, path=str(dest), created_by=user_id)
    try:
        src = sqlite3.connect(s.database_path.as_posix())
        dst = sqlite3.connect(dest.as_posix())
        with dst:
            src.backup(dst)
        dst.close()
        src.close()
        ok, msg = integrity_check(dest)
        rec.size = dest.stat().st_size
        rec.sha256 = _sha256(dest)
        rec.status = "verified" if ok else "failed"
        rec.verified_at = utcnow() if ok else None
        rec.message = "integrity_check ok" if ok else f"integrity_check: {msg}"
    except Exception as exc:
        rec.status = "failed"
        rec.message = str(exc)
    db.add(rec)
    db.flush()
    if rec.status == "failed":
        from .common import notify
        from ..models import User
        from ..security.auth import load_permissions

        admins = [u.id for u in db.execute(select(User).where(User.is_active.is_(True))).scalars()
                  if "backup.manage" in load_permissions(db, u)]
        notify(db, admins, "backup_failed", "Database backup failed", rec.message, "/backup", critical=True,
               dedupe_key=f"backupfail:{datetime.now():%Y%m%d%H}")
    return rec


def rotate(db: Session, keep: int) -> int:
    rows = list(db.execute(select(BackupRecord).where(BackupRecord.kind == "scheduled", BackupRecord.status != "deleted")
                           .order_by(BackupRecord.created_at.desc())).scalars())
    removed = 0
    for r in rows[keep:]:
        try:
            Path(r.path).unlink(missing_ok=True)
        except OSError:
            continue
        r.status = "deleted"
        removed += 1
    return removed


def verify(rec: BackupRecord) -> tuple[bool, str]:
    p = Path(rec.path)
    if not p.exists():
        return False, "Backup file is missing"
    if rec.sha256 and _sha256(p) != rec.sha256:
        return False, "Checksum mismatch: the backup file was changed"
    return integrity_check(p)


def preview(rec: BackupRecord) -> dict:
    ok, msg = verify(rec)
    out = {"ok": ok, "message": msg}
    if ok:
        out["counts"] = table_counts(Path(rec.path))
        out["current"] = table_counts(get_settings().database_path)
    return out


def test_restore_isolated(rec: BackupRecord) -> dict:
    """Copy the backup into a temporary directory, open it, run integrity + count checks, then delete it."""
    ok, msg = verify(rec)
    if not ok:
        return {"ok": False, "message": msg}
    tmp = Path(tempfile.mkdtemp(prefix="studioos-restore-test-", dir=get_settings().tmp_dir))
    try:
        target = tmp / "restored.sqlite3"
        shutil.copy2(rec.path, target)
        ok2, msg2 = integrity_check(target)
        counts = table_counts(target)
        return {"ok": ok2, "message": f"Isolated restore test: {msg2}", "counts": counts}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def restore_live(db: Session, rec: BackupRecord, user_id: int | None) -> dict:
    """Restore a verified backup over the live database. A pre-restore backup is made first."""
    from ..db import reset_engine

    ok, msg = verify(rec)
    if not ok:
        return {"ok": False, "message": msg}
    iso = test_restore_isolated(rec)
    if not iso["ok"]:
        return iso
    pre = create_backup(db, "pre_restore", user_id)
    db.commit()
    if pre.status == "failed":
        return {"ok": False, "message": "Could not create a pre-restore backup; restore aborted."}
    backup_path, backup_id = rec.path, rec.id
    db.close()
    reset_engine()
    s = get_settings()
    src = sqlite3.connect(backup_path)
    dst = sqlite3.connect(s.database_path.as_posix())
    with dst:
        src.backup(dst)
    src.close()
    dst.close()
    from ..db import session_scope
    from .common import audit

    with session_scope() as db2:
        db2.add(BackupRecord(kind="restore_log", path=backup_path, status="ok",
                             message=f"Restored from backup #{backup_id}; pre-restore backup {pre.path}",
                             created_by=user_id, restored_at=utcnow()))
        audit(db2, user_id, "backup.restore", "backup", backup_id, f"Database restored from {backup_path}")
    return {"ok": True, "message": "Database restored. Pre-restore backup kept at " + pre.path,
            "pre_restore_backup": pre.path}
