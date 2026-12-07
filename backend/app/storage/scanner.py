"""Read-only indexing of administrator-approved storage roots.

The scanner only *reads* directory entries and (bounded) file contents for hashing. It never
writes, renames, moves or deletes anything inside a storage root.
"""
from __future__ import annotations

import hashlib
import logging
import os
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import session_scope
from ..models import FileRecord, FileScanJob, ProjectFolderMapping, StorageRoot, User, utcnow
from .matcher import refresh_suggestions
from .paths import category_for, detect_revision, is_ignored, normalize_rel

log = logging.getLogger("studioos.scanner")

_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="studioos-scan")  # bounded concurrency
_root_locks: dict[int, threading.Lock] = {}
_locks_guard = threading.Lock()


def _root_lock(root_id: int) -> threading.Lock:
    with _locks_guard:
        return _root_locks.setdefault(root_id, threading.Lock())


def _ts(epoch: float) -> datetime:
    return datetime.fromtimestamp(epoch, tz=timezone.utc).replace(tzinfo=None)


def sha256_file(path: str, chunk: int = 1024 * 1024) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while True:
            b = fh.read(chunk)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def root_available(path: str) -> bool:
    try:
        return os.path.isdir(path) and os.access(path, os.R_OK)
    except OSError:
        return False


def _excluded(rel: str, patterns: list[str]) -> bool:
    for pat in patterns or []:
        pat = pat.strip("/")
        if pat and (rel == pat or rel.startswith(pat + "/")):
            return True
    return False


def walk(root_path: str, sub: str, excluded: list[str]) -> tuple[dict[str, dict], int]:
    """Iterative scandir walk; never follows symlinks. Returns {rel_path: info}, skipped_count."""
    out: dict[str, dict] = {}
    skipped = 0
    start = os.path.join(root_path, *sub.split("/")) if sub else root_path
    stack = [(start, sub)]
    while stack:
        abs_dir, rel_dir = stack.pop()
        try:
            it = os.scandir(abs_dir)
        except OSError:
            skipped += 1
            continue
        with it:
            for entry in it:
                name = entry.name
                if is_ignored(name):
                    continue
                rel = f"{rel_dir}/{name}" if rel_dir else name
                if _excluded(rel, excluded):
                    continue
                try:
                    if entry.is_symlink():
                        skipped += 1  # never follow or index symbolic links
                        continue
                    st = entry.stat(follow_symlinks=False)
                    is_dir = entry.is_dir(follow_symlinks=False)
                except OSError:
                    skipped += 1
                    continue
                ctime = getattr(st, "st_birthtime", None) or (st.st_ctime if os.name == "nt" else None)
                out[rel] = {"name": name, "is_dir": is_dir, "size": 0 if is_dir else st.st_size,
                            "mtime": _ts(st.st_mtime), "ctime": _ts(ctime) if ctime else None,
                            "parent": rel_dir}
                if is_dir:
                    stack.append((entry.path, rel))
    return out, skipped


def _project_for(rel: str, maps: list[ProjectFolderMapping]) -> int | None:
    for m in maps:
        if rel == m.rel_path or rel.startswith(m.rel_path + "/"):
            return m.project_id
    return None


def scan_root(root_id: int, kind: str = "full", sub: str = "") -> dict:
    """Synchronous scan. Safe to call from a worker thread. Returns stats."""
    lock = _root_lock(root_id)
    with lock:
        return _scan_locked(root_id, kind, sub)


def _scan_locked(root_id: int, kind: str, sub: str) -> dict:
    from ..services.common import audit, notify
    from ..services.search import index_files

    sub = normalize_rel(sub)
    stats = {"new": 0, "modified": 0, "renamed": 0, "moved": 0, "missing": 0, "restored": 0, "folders": 0,
             "files": 0, "skipped": 0, "hashed": 0}
    with session_scope() as db:
        root = db.get(StorageRoot, root_id)
        if root is None:
            return {"error": "root not found"}
        job = FileScanJob(storage_root_id=root_id, kind=kind, status="running", started_at=utcnow())
        db.add(job)
        db.flush()
        job_id = job.id
        if not root_available(root.path):
            was = root.status
            root.status = "disconnected"
            root.status_message = "Storage location is not reachable. Index records are preserved."
            job.status, job.finished_at, job.message = "disconnected", utcnow(), root.status_message
            if was != "disconnected":
                admins = db.execute(select(User.id).where(User.is_active.is_(True))).scalars().all()
                from ..security.auth import load_permissions

                targets = [u for u in admins if "storage.manage" in load_permissions(db, db.get(User, u))]
                notify(db, targets, "storage_missing", f"Storage disconnected: {root.name}",
                       f"{root.path} is not reachable. No records were deleted.", "/storage",
                       dedupe_key=f"storage-missing:{root.id}:{utcnow():%Y%m%d}", critical=True)
                audit(db, None, "storage.disconnected", "storage_root", root.id, f"{root.name} unreachable")
            return {"status": "disconnected"}
        root.status = "scanning"
        db.commit()
        root_path, excluded, hash_limit = root.path, list(root.excluded_patterns or []), root.hash_max_mb * 1024 * 1024

    try:
        seen, skipped = walk(root_path, sub, excluded)
    except Exception as exc:  # pragma: no cover - defensive
        with session_scope() as db:
            root = db.get(StorageRoot, root_id)
            root.status, root.status_message = "error", str(exc)
            job = db.get(FileScanJob, job_id)
            job.status, job.message, job.finished_at = "failed", str(exc), utcnow()
        return {"error": str(exc)}
    stats["skipped"] = skipped

    with session_scope() as db:
        maps = sorted(db.execute(select(ProjectFolderMapping).where(
            ProjectFolderMapping.storage_root_id == root_id, ProjectFolderMapping.status == "approved")).scalars(),
            key=lambda m: -len(m.rel_path))
        q = select(FileRecord).where(FileRecord.storage_root_id == root_id)
        if sub:
            q = q.where((FileRecord.rel_path == sub) | (FileRecord.rel_path.like(sub.replace("%", r"\%") + "/%", escape="\\")))
        existing = {f.rel_path: f for f in db.execute(q).scalars()}
        if sub:
            existing.pop(sub, None)
        now = utcnow()

        added_paths = [r for r in seen if r not in existing]
        gone = [f for r, f in existing.items() if r not in seen and f.status == "active"]

        # Rename / move detection: same size + mtime + extension, file only.
        def key(size, mtime, name):
            return (size, mtime, category_for(name)[0])

        gone_by_key: dict[tuple, list[FileRecord]] = {}
        for f in gone:
            if not f.is_dir:
                gone_by_key.setdefault(key(f.size, f.modified_fs, f.name), []).append(f)
        renamed_targets: set[str] = set()
        for rel in added_paths:
            info = seen[rel]
            if info["is_dir"]:
                continue
            cands = gone_by_key.get(key(info["size"], info["mtime"], info["name"]))
            if cands:
                f = cands.pop(0)
                old_parent = f.parent_path
                f.previous_path = f.rel_path
                f.rel_path, f.name, f.parent_path = rel, info["name"], info["parent"]
                f.last_change = "renamed" if old_parent == info["parent"] else "moved"
                f.status, f.last_seen_at = "active", now
                f.detected_revision = detect_revision(info["name"])
                f.project_id = _project_for(rel, maps)
                stats["renamed" if f.last_change == "renamed" else "moved"] += 1
                renamed_targets.add(rel)
                gone.remove(f)
                existing[rel] = f

        for rel in added_paths:
            if rel in renamed_targets:
                continue
            info = seen[rel]
            ext, cat = category_for(info["name"]) if not info["is_dir"] else ("", "folder")
            f = FileRecord(storage_root_id=root_id, rel_path=rel, parent_path=info["parent"], name=info["name"],
                           is_dir=info["is_dir"], extension=ext, category=cat, size=info["size"],
                           created_fs=info["ctime"], modified_fs=info["mtime"], discovered_at=now, last_seen_at=now,
                           last_change="new", status="active", project_id=_project_for(rel, maps),
                           detected_revision="" if info["is_dir"] else detect_revision(info["name"]))
            if not info["is_dir"] and info["size"] <= hash_limit:
                try:
                    f.content_hash = sha256_file(os.path.join(root_path, *rel.split("/")))
                    stats["hashed"] += 1
                except OSError:
                    pass
            db.add(f)
            stats["folders" if info["is_dir"] else "new"] += 1

        for rel, f in existing.items():
            if rel in renamed_targets or rel not in seen:
                continue
            info = seen[rel]
            changed = (not f.is_dir) and (f.size != info["size"] or f.modified_fs != info["mtime"])
            if f.status != "active":
                f.status, f.last_change = "active", "restored"
                stats["restored"] += 1
            if changed:
                f.size, f.modified_fs, f.last_change = info["size"], info["mtime"], "modified"
                if info["size"] <= hash_limit:
                    try:
                        f.content_hash = sha256_file(os.path.join(root_path, *rel.split("/")))
                        stats["hashed"] += 1
                    except OSError:
                        pass
                else:
                    f.content_hash = ""
                stats["modified"] += 1
            f.last_seen_at = now
            pid = _project_for(rel, maps)
            if f.project_id != pid:
                f.project_id = pid

        for f in gone:
            f.status, f.last_change = "missing", "missing"
            stats["missing"] += 1

        db.flush()
        stats["files"] = sum(1 for i in seen.values() if not i["is_dir"])
        root = db.get(StorageRoot, root_id)
        root.status, root.status_message, root.last_scan_at = "online", "", now
        root.file_count = db.query(FileRecord).filter(FileRecord.storage_root_id == root_id,
                                                      FileRecord.is_dir.is_(False),
                                                      FileRecord.status == "active").count()
        refresh_suggestions(db, root_id)
        job = db.get(FileScanJob, job_id)
        job.status, job.finished_at, job.stats = "done", utcnow(), stats
        if any(stats[k] for k in ("new", "modified", "renamed", "moved", "missing")):
            audit(db, None, "storage.scan", "storage_root", root_id,
                  f"Scan of {root.name}: " + ", ".join(f"{k} {v}" for k, v in stats.items() if v))
        # notify project managers about new files in their mapped projects (one per project per scan)
        if stats["new"]:
            from ..models import Project
            recent = db.execute(select(FileRecord.project_id).where(
                FileRecord.storage_root_id == root_id, FileRecord.discovered_at == now,
                FileRecord.project_id.is_not(None))).scalars().all()
            for pid in set(recent):
                p = db.get(Project, pid)
                if p and p.manager_id:
                    notify(db, [p.manager_id], "new_file", f"New files in {p.name}",
                           f"{recent.count(pid)} new file(s) detected", f"/projects/{pid}?tab=files",
                           dedupe_key=f"newfiles:{pid}:{now:%Y%m%d%H%M}")
        index_files(db, root_id)
    log.info("scan root=%s kind=%s sub=%s stats=%s", root_id, kind, sub, stats)
    return stats


def queue_scan(root_id: int, kind: str = "full", sub: str = "") -> None:
    _executor.submit(_safe_scan, root_id, kind, sub)


def _safe_scan(root_id: int, kind: str, sub: str) -> None:
    try:
        scan_root(root_id, kind, sub)
    except Exception:  # pragma: no cover
        log.exception("scan failed for root %s", root_id)


def duplicate_candidates(db: Session, root_id: int | None = None, limit: int = 200) -> list[list[FileRecord]]:
    from sqlalchemy import func

    q = select(FileRecord.content_hash).where(FileRecord.content_hash != "", FileRecord.status == "active",
                                             FileRecord.is_dir.is_(False))
    if root_id:
        q = q.where(FileRecord.storage_root_id == root_id)
    hashes = db.execute(q.group_by(FileRecord.content_hash).having(func.count() > 1).limit(limit)).scalars().all()
    groups = []
    for h in hashes:
        groups.append(list(db.execute(select(FileRecord).where(FileRecord.content_hash == h,
                                                               FileRecord.status == "active")).scalars()))
    return groups
