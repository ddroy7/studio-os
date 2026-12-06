"""File helpers: resolve on-disk path safely, record versions, make immutable snapshots."""
from __future__ import annotations

import hashlib
import os
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import FileRecord, FileVersion, StorageRoot
from ..storage.paths import UnsafePathError, safe_join


def disk_path(db: Session, f: FileRecord) -> Path:
    root = db.get(StorageRoot, f.storage_root_id)
    if root is None:
        raise HTTPException(404, "Storage root not found")
    if root.status == "disconnected" or not os.path.isdir(root.path):
        raise HTTPException(503, "Storage location is disconnected")
    try:
        p = safe_join(root.path, f.rel_path)
    except UnsafePathError as exc:
        raise HTTPException(403, str(exc))
    if not p.exists():
        raise HTTPException(410, "File is missing from storage")
    return p


def version_path(v: FileVersion) -> Path:
    s = get_settings()
    p = (s.data_dir / v.stored_path).resolve()
    if not str(p).startswith(str(s.data_dir.resolve())):
        raise HTTPException(403, "Invalid stored path")
    return p


def sha256_path(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _next_no(db: Session, file_id: int) -> int:
    return (db.execute(select(func.max(FileVersion.version_no)).where(FileVersion.file_id == file_id)).scalar() or 0) + 1


def record_source_version(db: Session, f: FileRecord, user_id: int | None, note: str = "") -> FileVersion:
    """Record the current state of the source file (hash, size, mtime) without copying it."""
    p = disk_path(db, f)
    st = p.stat()
    digest = sha256_path(p)
    last = db.execute(select(FileVersion).where(FileVersion.file_id == f.id, FileVersion.kind == "source")
                      .order_by(FileVersion.version_no.desc())).scalars().first()
    if last and last.sha256 == digest:
        return last
    v = FileVersion(file_id=f.id, version_no=_next_no(db, f.id), kind="source", label=f.detected_revision,
                    original_name=f.name, size=st.st_size, sha256=digest,
                    source_mtime=datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).replace(tzinfo=None),
                    note=note, created_by=user_id)
    db.add(v)
    db.flush()
    return v


def make_snapshot(db: Session, f: FileRecord, user_id: int | None, label: str = "", note: str = "") -> FileVersion:
    """Copy the source file into <data>/issued-documents as an immutable snapshot with checksum."""
    src = disk_path(db, f)
    s = get_settings()
    sub = s.issued_dir / datetime.now().strftime("%Y") / uuid.uuid4().hex
    sub.mkdir(parents=True, exist_ok=True)
    dest = sub / f.name
    shutil.copy2(src, dest)
    try:
        os.chmod(dest, 0o444)  # read-only marker; real immutability relies on folder ACLs (see docs)
    except OSError:
        pass
    v = FileVersion(file_id=f.id, version_no=_next_no(db, f.id), kind="snapshot", label=label or f.detected_revision,
                    stored_path=str(dest.relative_to(s.data_dir)), original_name=f.name, size=dest.stat().st_size,
                    sha256=sha256_path(dest), note=note, created_by=user_id, immutable=True)
    db.add(v)
    db.flush()
    return v


async def save_upload(upload, subdir: str) -> tuple[Path, int, str]:
    s = get_settings()
    dest_dir = s.uploads_dir / subdir
    dest_dir.mkdir(parents=True, exist_ok=True)
    name = Path(upload.filename or "upload.bin").name
    dest = dest_dir / f"{uuid.uuid4().hex}_{name}"
    limit = s.file.max_upload_mb * 1024 * 1024
    size = 0
    h = hashlib.sha256()
    with open(dest, "wb") as fh:
        while chunk := await upload.read(1 << 20):
            size += len(chunk)
            if size > limit:
                fh.close()
                dest.unlink(missing_ok=True)
                raise HTTPException(413, f"File exceeds the {s.file.max_upload_mb} MB upload limit")
            h.update(chunk)
            fh.write(chunk)
    return dest, size, h.hexdigest()
