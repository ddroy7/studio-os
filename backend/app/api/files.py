"""Storage management (admin), file explorer, preview/download, versions, permissions, access requests."""
from __future__ import annotations

import os
import string
from datetime import date, datetime

from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select

from ..config import get_settings
from ..models import (AccessRequest, FileAccessLog, FileComment, FileFavorite, FilePermission, FileRecord, FileScanJob,
                      FileVersion, MappingHistory, Project, ProjectFolderMapping, StorageRoot, Task, TaskAttachment, User,
                      utcnow)
from ..security.rbac import FILE_ACTIONS
from ..services.access import FileAccess, ensure_file, visible_project_ids
from ..services.filesvc import disk_path, save_upload, version_path
from ..storage.matcher import apply_mapping, assign_projects_for_root, refresh_suggestions
from ..storage.paths import PREVIEWABLE, UnsafePathError, normalize_rel, revision_base, safe_join
from ..storage.scanner import duplicate_candidates, queue_scan, root_available, scan_root
from .deps import (Depends, HTTPException, In, Principal, Request, Session, apply, audit, client_ip, current_principal,
                   get_db, get_or_404, notify, require, row_dict, user_brief, user_label)

router = APIRouter(prefix="/api", tags=["files"])


def file_out(db: Session, f: FileRecord, fa: FileAccess | None = None, detail: bool = False) -> dict:
    d = {"id": f.id, "name": f.name, "rel_path": f.rel_path, "parent_path": f.parent_path, "is_dir": f.is_dir,
         "extension": f.extension, "category": f.category, "size": f.size, "status": f.status,
         "modified": f.modified_fs.isoformat() + "Z" if f.modified_fs else None,
         "created": f.created_fs.isoformat() + "Z" if f.created_fs else None,
         "discovered_at": f.discovered_at.isoformat() + "Z", "last_change": f.last_change,
         "revision": f.detected_revision, "project_id": f.project_id, "root_id": f.storage_root_id,
         "review_status": f.review_status, "previewable": f.extension in PREVIEWABLE}
    if fa is not None:
        d["actions"] = sorted(fa.actions_for(f))
    return d


# ================================================================ storage management (admin only)
class RootIn(In):
    name: str | None = None
    path: str | None = None
    kind: str | None = None
    monitoring: bool | None = None
    use_watchdog: bool | None = None
    scan_interval_minutes: int | None = None
    excluded_patterns: list[str] | None = None
    hash_max_mb: int | None = None


def root_out(r: StorageRoot) -> dict:
    d = row_dict(r)
    d["available"] = root_available(r.path)
    return d


@router.get("/storage/roots")
def list_roots(p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    return [root_out(r) for r in db.execute(select(StorageRoot).order_by(StorageRoot.id)).scalars()]


@router.post("/storage/roots")
def add_root(body: RootIn, request: Request, p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    if not body.path:
        raise HTTPException(422, "Path is required")
    path = body.path.strip()
    if not os.path.isabs(path) and not path.startswith("\\\\"):
        raise HTTPException(422, "Use an absolute path or a UNC path (\\\\SERVER\\Share\\Folder)")
    if not os.path.isdir(path):
        raise HTTPException(422, "The server cannot reach this folder. Check the path, drive or network share.")
    real = os.path.realpath(path)
    for r in db.execute(select(StorageRoot)).scalars():
        other = os.path.realpath(r.path)
        if real == other or real.startswith(other + os.sep) or other.startswith(real + os.sep):
            raise HTTPException(409, f"Overlaps with existing storage location '{r.name}'")
    is_unc = path.startswith("\\\\")
    r = StorageRoot(name=body.name or os.path.basename(path.rstrip("\\/")) or path, path=path,
                    kind=body.kind or ("network" if is_unc else "local"),
                    use_watchdog=body.use_watchdog if body.use_watchdog is not None else not is_unc)
    apply(r, body.model_dump(exclude_unset=True, exclude={"name", "path", "kind", "use_watchdog"}))
    db.add(r)
    audit(db, p.id, "storage.add", "storage_root", None, f"Registered storage {path}", ip=client_ip(request))
    db.commit()
    queue_scan(r.id)
    return root_out(r)


@router.patch("/storage/roots/{rid}")
def update_root(rid: int, body: RootIn, p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    r = get_or_404(db, StorageRoot, rid, "Storage location")
    data = body.model_dump(exclude_unset=True)
    if "path" in data and data["path"] != r.path:
        if not os.path.isdir(data["path"]):
            raise HTTPException(422, "The server cannot reach this folder")
    if "excluded_patterns" in data:
        data["excluded_patterns"] = [normalize_rel(x) for x in data["excluded_patterns"] if x.strip()]
    changed = apply(r, data)
    if "monitoring" in changed:
        r.status = "disabled" if not r.monitoring else "pending"
    audit(db, p.id, "storage.update", "storage_root", rid, f"Updated {', '.join(changed)}")
    db.commit()
    return root_out(r)


@router.delete("/storage/roots/{rid}")
def remove_root(rid: int, p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    """Removes the *index* for this location. Files on disk are never touched."""
    r = get_or_404(db, StorageRoot, rid, "Storage location")
    from ..models import MessageAttachment, TaskAttachment, TransferAttachment

    ids = select(FileRecord.id).where(FileRecord.storage_root_id == rid)
    linked = sum(db.execute(select(func.count()).select_from(m).where(m.file_id.in_(ids))).scalar() or 0
                 for m in (TaskAttachment, TransferAttachment, MessageAttachment, FileVersion, FileComment))
    if linked:
        # removing the index would cascade-delete task/transfer/message links, versions and comments
        raise HTTPException(409, f"{linked} task, transfer, message, version or comment records refer to files in this "
                                 "location. Turn monitoring off instead to keep that history.")
    db.delete(r)
    audit(db, p.id, "storage.remove", "storage_root", rid, f"Unregistered {r.path} (files on disk untouched)")
    db.commit()
    return {"ok": True}


@router.post("/storage/roots/{rid}/scan")
def scan(rid: int, wait: bool = False, p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    get_or_404(db, StorageRoot, rid, "Storage location")
    if wait:
        return scan_root(rid, "full")
    queue_scan(rid)
    return {"queued": True}


class ExcludeIn(In):
    rel_path: str


@router.post("/storage/roots/{rid}/exclude")
def exclude_folder(rid: int, body: ExcludeIn, p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    r = get_or_404(db, StorageRoot, rid, "Storage location")
    rel = normalize_rel(body.rel_path)
    r.excluded_patterns = sorted(set((r.excluded_patterns or []) + [rel]))
    m = db.execute(select(ProjectFolderMapping).where(ProjectFolderMapping.storage_root_id == rid,
                                                      ProjectFolderMapping.rel_path == rel)).scalar_one_or_none()
    if m:
        apply_mapping(db, m, None, p.id, "excluded")
    audit(db, p.id, "storage.exclude", "storage_root", rid, f"Excluded {rel}")
    db.commit()
    return {"ok": True}


@router.get("/storage/jobs")
def jobs(root_id: int | None = None, p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    q = select(FileScanJob).order_by(FileScanJob.id.desc()).limit(50)
    if root_id:
        q = q.where(FileScanJob.storage_root_id == root_id)
    return [row_dict(j) for j in db.execute(q).scalars()]


@router.get("/storage/browse")
def browse_server(path: str = "", p: Principal = Depends(require("storage.manage"))):
    """Server-side directory browser (folders only) for choosing storage roots."""
    if not path:
        if os.name == "nt":
            drives = [f"{d}:\\" for d in string.ascii_uppercase if os.path.exists(f"{d}:\\")]
            return {"path": "", "parent": None, "dirs": [{"name": d, "path": d} for d in drives]}
        path = os.path.expanduser("~") if os.name != "nt" else "C:\\"
        roots = ["/Volumes", "/mnt", "/media", path]
        return {"path": "", "parent": None, "dirs": [{"name": r, "path": r} for r in roots if os.path.isdir(r)]}
    if not os.path.isdir(path):
        raise HTTPException(404, "Folder not found")
    dirs = []
    try:
        with os.scandir(path) as it:
            for e in it:
                try:
                    if e.is_dir(follow_symlinks=False) and not e.name.startswith("."):
                        dirs.append({"name": e.name, "path": e.path})
                except OSError:
                    continue
    except PermissionError:
        raise HTTPException(403, "The server account cannot read this folder")
    parent = os.path.dirname(path.rstrip("\\/")) or None
    return {"path": path, "parent": parent, "dirs": sorted(dirs, key=lambda d: d["name"].lower())[:500]}


@router.get("/storage/mappings")
def mappings(root_id: int | None = None, status: str = "", p: Principal = Depends(require("storage.manage")),
             db: Session = Depends(get_db)):
    q = select(ProjectFolderMapping).order_by(ProjectFolderMapping.status, ProjectFolderMapping.rel_path)
    if root_id:
        q = q.where(ProjectFolderMapping.storage_root_id == root_id)
    if status:
        q = q.where(ProjectFolderMapping.status.in_(status.split(",")))
    out = []
    for m in db.execute(q).scalars():
        d = row_dict(m)
        for k in ("project_id", "suggested_project_id"):
            pr = db.get(Project, getattr(m, k)) if getattr(m, k) else None
            d[k.replace("_id", "")] = {"id": pr.id, "code": pr.code, "name": pr.name} if pr else None
        if m.suggested_project_id:
            others = db.execute(select(ProjectFolderMapping.rel_path).where(
                ProjectFolderMapping.project_id == m.suggested_project_id, ProjectFolderMapping.status == "approved",
                ProjectFolderMapping.id != m.id)).scalars().all()
            d["project_already_mapped_to"] = others
        out.append(d)
    return out


class MappingDecisionIn(In):
    project_id: int | None = None
    note: str = ""


@router.post("/storage/mappings/{mid}/approve")
def approve_mapping(mid: int, body: MappingDecisionIn, p: Principal = Depends(require("storage.manage")),
                    db: Session = Depends(get_db)):
    m = get_or_404(db, ProjectFolderMapping, mid, "Mapping")
    pid = body.project_id or m.suggested_project_id
    if not pid or not db.get(Project, pid):
        raise HTTPException(422, "Choose a project")
    apply_mapping(db, m, pid, p.id, "approved", body.note)
    audit(db, p.id, "storage.mapping_approve", "folder_mapping", mid, f"{m.rel_path} → project #{pid}", project_id=pid)
    db.commit()
    return {"ok": True}


@router.post("/storage/mappings/{mid}/reject")
def reject_mapping(mid: int, body: MappingDecisionIn, p: Principal = Depends(require("storage.manage")),
                   db: Session = Depends(get_db)):
    m = get_or_404(db, ProjectFolderMapping, mid, "Mapping")
    apply_mapping(db, m, None, p.id, "rejected", body.note)
    audit(db, p.id, "storage.mapping_reject", "folder_mapping", mid, m.rel_path)
    db.commit()
    return {"ok": True}


@router.post("/storage/mappings/{mid}/reset")
def reset_mapping(mid: int, p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    m = get_or_404(db, ProjectFolderMapping, mid, "Mapping")
    apply_mapping(db, m, None, p.id, "pending", "reset")
    refresh_suggestions(db, m.storage_root_id)
    db.commit()
    return {"ok": True}


class ManualMapIn(In):
    root_id: int
    rel_path: str
    project_id: int


@router.post("/storage/mappings/manual")
def manual_mapping(body: ManualMapIn, p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    get_or_404(db, StorageRoot, body.root_id, "Storage location")
    get_or_404(db, Project, body.project_id, "Project")
    rel = normalize_rel(body.rel_path)
    if not db.execute(select(FileRecord.id).where(FileRecord.storage_root_id == body.root_id, FileRecord.rel_path == rel,
                                                  FileRecord.is_dir.is_(True))).first():
        raise HTTPException(404, "Folder is not in the index (run a scan first)")
    m = db.execute(select(ProjectFolderMapping).where(ProjectFolderMapping.storage_root_id == body.root_id,
                                                      ProjectFolderMapping.rel_path == rel)).scalar_one_or_none()
    if m is None:
        m = ProjectFolderMapping(storage_root_id=body.root_id, rel_path=rel, reason="Manual association")
        db.add(m)
        db.flush()
    apply_mapping(db, m, body.project_id, p.id, "approved", "manual")
    audit(db, p.id, "storage.mapping_manual", "folder_mapping", m.id, f"{rel} → project #{body.project_id}",
          project_id=body.project_id)
    db.commit()
    return {"ok": True, "id": m.id}


@router.get("/storage/mappings/{mid}/history")
def mapping_history(mid: int, p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    return [{**row_dict(h), "user": user_label(db, h.user_id)} for h in db.execute(
        select(MappingHistory).where(MappingHistory.mapping_id == mid).order_by(MappingHistory.at)).scalars()]


@router.get("/storage/duplicates")
def duplicates(root_id: int | None = None, p: Principal = Depends(require("storage.manage")), db: Session = Depends(get_db)):
    return [[file_out(db, f) for f in g] for g in duplicate_candidates(db, root_id)]


# ================================================================ explorer
def _candidate_files(db: Session, fa: FileAccess, root_id: int | None):
    """Bounded candidate set for non-admin users (grants, task files, managed projects)."""
    q = select(FileRecord).where(FileRecord.status != "missing")
    if root_id:
        q = q.where(FileRecord.storage_root_id == root_id)
    if fa.admin:
        return q
    conds = []
    grant_rows = db.execute(select(FilePermission).where(FilePermission.effect == "allow")).scalars().all()
    for g in grant_rows:
        if not fa._applies(g):
            continue
        if g.rel_path == "":
            conds.append(FileRecord.storage_root_id == g.storage_root_id)
        else:
            esc = g.rel_path.replace("%", r"\%").replace("_", r"\_")
            conds.append((FileRecord.storage_root_id == g.storage_root_id) &
                         ((FileRecord.rel_path == g.rel_path) | FileRecord.rel_path.like(esc + "/%", escape="\\")))
    if fa.task_file_ids:
        conds.append(FileRecord.id.in_(fa.task_file_ids))
    managed = [pid for pid, role in fa.proj_roles.items() if role == "manager"]
    if managed:
        conds.append(FileRecord.project_id.in_(managed))
    if not conds:
        return q.where(FileRecord.id == -1)
    return q.where(or_(*conds))


@router.get("/files/roots")
def explorer_roots(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    fa = FileAccess(db, p)
    out = []
    for r in db.execute(select(StorageRoot).order_by(StorageRoot.name)).scalars():
        if fa.admin or db.execute(_candidate_files(db, fa, r.id).limit(1)).first():
            out.append({"id": r.id, "name": r.name, "status": r.status})
    return out


@router.get("/files/tree")
def tree(root_id: int, path: str = "", p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    r = get_or_404(db, StorageRoot, root_id, "Storage location")
    try:
        rel = normalize_rel(path)
    except UnsafePathError as exc:
        raise HTTPException(400, str(exc))
    fa = FileAccess(db, p)
    children = list(db.execute(select(FileRecord).where(FileRecord.storage_root_id == root_id, FileRecord.parent_path == rel,
                                                        FileRecord.status != "missing")
                               .order_by(FileRecord.is_dir.desc(), FileRecord.name)).scalars())
    if fa.admin:
        visible = children
    else:
        allowed_files = [f for f in db.execute(_candidate_files(db, fa, root_id)).scalars() if fa.can(f, "view")]
        vis_dirs: set[str] = set()
        vis_paths = set()
        for f in allowed_files:
            vis_paths.add(f.rel_path)
            parts = f.rel_path.split("/")
            for i in range(1, len(parts)):
                vis_dirs.add("/".join(parts[:i]))
        visible = [c for c in children if c.rel_path in vis_paths or (c.is_dir and c.rel_path in vis_dirs)]
        if rel and rel not in vis_dirs and rel not in vis_paths:
            raise HTTPException(404, "Folder not found")
    crumbs = [{"name": r.name, "path": ""}]
    acc = []
    for part in [x for x in rel.split("/") if x]:
        acc.append(part)
        crumbs.append({"name": part, "path": "/".join(acc)})
    return {"root": {"id": r.id, "name": r.name, "status": r.status}, "path": rel, "breadcrumbs": crumbs,
            "items": [file_out(db, f, fa) for f in visible]}


@router.get("/files")
def search_files(q: str = "", category: str = "", project_id: int | None = None, root_id: int | None = None,
                 extension: str = "", modified_from: date | None = None, modified_to: date | None = None,
                 status: str = "", limit: int = 200, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    fa = FileAccess(db, p)
    query = _candidate_files(db, fa, root_id).where(FileRecord.is_dir.is_(False))
    if q:
        query = query.where(FileRecord.name.ilike(f"%{q}%"))
    if category:
        query = query.where(FileRecord.category.in_(category.split(",")))
    if extension:
        query = query.where(FileRecord.extension == extension.lower().lstrip("."))
    if project_id:
        query = query.where(FileRecord.project_id == project_id)
    if modified_from:
        query = query.where(FileRecord.modified_fs >= datetime.combine(modified_from, datetime.min.time()))
    if modified_to:
        query = query.where(FileRecord.modified_fs <= datetime.combine(modified_to, datetime.max.time()))
    if status:
        query = query.where(FileRecord.status == status)
    rows = db.execute(query.order_by(FileRecord.modified_fs.desc()).limit(min(limit, 1000) * 3)).scalars()
    out = []
    for f in rows:
        if fa.can(f, "view"):
            out.append(file_out(db, f, fa))
            if len(out) >= limit:
                break
    return out


@router.get("/files/recent")
def recent(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    fa = FileAccess(db, p)
    rows = db.execute(_candidate_files(db, fa, None).where(FileRecord.is_dir.is_(False))
                      .order_by(FileRecord.modified_fs.desc()).limit(300)).scalars()
    return [file_out(db, f, fa) for f in rows if fa.can(f, "view")][:30]


@router.get("/files/favorites")
def favorites(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    fa = FileAccess(db, p)
    rows = db.execute(select(FileRecord).join(FileFavorite, FileFavorite.file_id == FileRecord.id)
                      .where(FileFavorite.user_id == p.id)).scalars()
    return [file_out(db, f, fa) for f in rows if fa.can(f, "view")]


@router.post("/files/{fid}/favorite")
def toggle_favorite(fid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_file(db, p, fid, "view")
    fav = db.get(FileFavorite, (p.id, fid))
    if fav:
        db.delete(fav)
    else:
        db.add(FileFavorite(user_id=p.id, file_id=fid))
    db.commit()
    return {"favorite": fav is None}


@router.get("/files/{fid}")
def file_detail(fid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    f = ensure_file(db, p, fid, "view")
    fa = FileAccess(db, p)
    acts = fa.actions_for(f)
    d = file_out(db, f, fa, detail=True)
    pr = db.get(Project, f.project_id) if f.project_id else None
    vis = visible_project_ids(db, p)
    d["project"] = {"id": pr.id, "code": pr.code, "name": pr.name} if pr and (vis is None or pr.id in vis) else None
    root = db.get(StorageRoot, f.storage_root_id)
    d["root_name"] = root.name if root else ""
    if "download" in acts and root:
        sep = "\\" if (root.path.startswith("\\\\") or ":\\" in root.path) else "/"
        d["native_path"] = root.path.rstrip("\\/") + sep + f.rel_path.replace("/", sep)
    d["content_hash"] = f.content_hash
    d["previous_path"] = f.previous_path
    d["favorite"] = db.get(FileFavorite, (p.id, fid)) is not None
    d["tasks"] = [{"id": t.id, "title": t.title, "status": t.status} for t in db.execute(
        select(Task).join(TaskAttachment, TaskAttachment.task_id == Task.id).where(TaskAttachment.file_id == fid)).scalars()]
    base = revision_base(f.name)
    sibs = db.execute(select(FileRecord).where(FileRecord.storage_root_id == f.storage_root_id,
                                               FileRecord.parent_path == f.parent_path, FileRecord.is_dir.is_(False),
                                               FileRecord.extension == f.extension)).scalars()
    d["revisions"] = sorted([file_out(db, s) for s in sibs if revision_base(s.name) == base and fa.can(s, "view")],
                            key=lambda x: x["revision"])
    d["versions"] = [{**row_dict(v, exclude={"stored_path"}), "by": user_label(db, v.created_by)} for v in db.execute(
        select(FileVersion).where(FileVersion.file_id == fid).order_by(FileVersion.version_no.desc())).scalars()]
    d["comments"] = [{**row_dict(c), "user": user_brief(db, c.user_id)} for c in db.execute(
        select(FileComment).where(FileComment.file_id == fid).order_by(FileComment.created_at)).scalars()]
    if "manage" in acts:
        d["access_history"] = [{"user": user_label(db, a.user_id), "action": a.action, "at": a.at.isoformat() + "Z"}
                               for a in db.execute(select(FileAccessLog).where(FileAccessLog.file_id == fid)
                                                   .order_by(FileAccessLog.at.desc()).limit(50)).scalars()]
    return d


def _log(db: Session, fid: int, uid: int, action: str) -> None:
    db.add(FileAccessLog(file_id=fid, user_id=uid, action=action))
    db.commit()


SAFE_HEADERS = {"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
                "Cache-Control": "private, no-store"}


@router.get("/files/{fid}/preview")
def preview(fid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    f = ensure_file(db, p, fid, "preview")
    mime = PREVIEWABLE.get(f.extension)
    if not mime:
        raise HTTPException(415, "No in-browser preview for this format. Download it or open it in its native application.")
    path = disk_path(db, f)
    _log(db, fid, p.id, "preview")
    headers = dict(SAFE_HEADERS)
    if f.extension == "pdf":
        headers.pop("Content-Security-Policy")  # browser PDF viewer needs to run; served same-origin, no HTML
    return FileResponse(path, media_type=mime, headers=headers, content_disposition_type="inline", filename=f.name)


@router.get("/files/{fid}/download")
def download(fid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    f = ensure_file(db, p, fid, "download")
    if f.is_dir:
        raise HTTPException(400, "Folders cannot be downloaded")
    path = disk_path(db, f)
    _log(db, fid, p.id, "download")
    return FileResponse(path, media_type="application/octet-stream", filename=f.name, headers=SAFE_HEADERS)


@router.get("/files/versions/{vid}/download")
def download_version(vid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    v = get_or_404(db, FileVersion, vid, "Version")
    ensure_file(db, p, v.file_id, "download")
    if not v.stored_path:
        raise HTTPException(400, "This version is a recorded state of the source file; download the file itself.")
    _log(db, v.file_id, p.id, "download_version")
    return FileResponse(version_path(v), media_type="application/octet-stream", filename=v.original_name, headers=SAFE_HEADERS)


@router.post("/files/{fid}/versions")
async def upload_version(fid: int, note: str = Form(""), label: str = Form(""), file: UploadFile = File(...),
                         p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Store an authorized new version in application storage. The source folder is not modified."""
    f = ensure_file(db, p, fid, "view")
    fa = FileAccess(db, p)
    if not (fa.can(f, "upload") or fa.can(f, "revise")):
        raise HTTPException(403, "You cannot upload versions of this file")
    dest, size, digest = await save_upload(file, f"versions/{fid}")
    from ..services.filesvc import _next_no

    v = FileVersion(file_id=fid, version_no=_next_no(db, fid), kind="upload", label=label[:40],
                    stored_path=str(dest.relative_to(get_settings().data_dir)), original_name=os.path.basename(file.filename or f.name),
                    size=size, sha256=digest, note=note, created_by=p.id)
    db.add(v)
    audit(db, p.id, "file.version_upload", "file", fid, f"Uploaded version {v.version_no} of {f.name}", project_id=f.project_id)
    db.commit()
    return {"id": v.id, "version_no": v.version_no}


class TextIn(In):
    body: str


@router.post("/files/{fid}/comments")
def comment(fid: int, body: TextIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    f = ensure_file(db, p, fid, "view")
    if not body.body:
        raise HTTPException(422, "Empty comment")
    c = FileComment(file_id=fid, user_id=p.id, body=body.body[:5000])
    db.add(c)
    db.commit()
    return row_dict(c)


@router.post("/files/{fid}/mark-review")
def mark_review(fid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    f = ensure_file(db, p, fid, "view")
    f.review_status = "for_review"
    audit(db, p.id, "file.mark_review", "file", fid, f"{f.name} marked for review", project_id=f.project_id)
    if f.project_id:
        pr = db.get(Project, f.project_id)
        if pr and pr.manager_id:
            notify(db, [pr.manager_id], "review_request", f"File marked for review: {f.name}", "", f"/files?file={fid}")
    db.commit()
    return {"ok": True}


@router.post("/files/{fid}/approve")
def approve_file(fid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    f = ensure_file(db, p, fid, "approve")
    from ..services.filesvc import record_source_version

    v = record_source_version(db, f, p.id, "Approved")
    f.review_status = "approved"
    audit(db, p.id, "file.approve", "file", fid, f"{f.name} approved (version {v.version_no}, sha256 {v.sha256[:12]})",
          project_id=f.project_id)
    db.commit()
    return {"ok": True, "version_id": v.id}


# ================================================================ permissions
class PermIn(In):
    root_id: int
    rel_path: str = ""
    is_folder: bool = True
    principal_type: str
    principal_id: int | None = None
    principal_value: str = ""
    actions: list[str]
    effect: str = "allow"
    note: str = ""


def _can_manage_path(db: Session, p: Principal, root_id: int, rel: str) -> bool:
    fa = FileAccess(db, p)
    if fa.admin:
        return True
    f = db.execute(select(FileRecord).where(FileRecord.storage_root_id == root_id, FileRecord.rel_path == rel)).scalar_one_or_none()
    return bool(f and fa.can(f, "manage"))


@router.get("/files/permissions/list")
def list_permissions(root_id: int, rel_path: str = "", p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    rel = normalize_rel(rel_path)
    if not _can_manage_path(db, p, root_id, rel):
        raise HTTPException(403, "You cannot manage permissions here")
    anc = [""] + ["/".join(rel.split("/")[: i + 1]) for i in range(len([x for x in rel.split("/") if x]))]
    rows = db.execute(select(FilePermission).where(FilePermission.storage_root_id == root_id,
                                                   FilePermission.rel_path.in_(anc))).scalars()
    out = []
    for g in rows:
        d = row_dict(g)
        d["inherited"] = g.rel_path != rel
        d["principal_label"] = _principal_label(db, g)
        d["granted_by_name"] = user_label(db, g.granted_by)
        out.append(d)
    return out


def _principal_label(db: Session, g: FilePermission) -> str:
    from ..models import Department

    if g.principal_type == "user":
        return user_label(db, g.principal_id)
    if g.principal_type in {"project_team", "project_role"}:
        pr = db.get(Project, g.principal_id) if g.principal_id else None
        base = f"{pr.code} team" if pr else "project team"
        return base if g.principal_type == "project_team" else f"{base} · {g.principal_value}s"
    if g.principal_type == "department":
        d = db.get(Department, g.principal_id) if g.principal_id else None
        return f"Department: {d.name}" if d else "department"
    if g.principal_type == "role":
        return f"Role: {g.principal_value}"
    return g.principal_type


@router.post("/files/permissions")
def grant(body: PermIn, request: Request, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    rel = normalize_rel(body.rel_path)
    get_or_404(db, StorageRoot, body.root_id, "Storage location")
    if not _can_manage_path(db, p, body.root_id, rel):
        raise HTTPException(403, "You cannot manage permissions here")
    if body.principal_type not in {"user", "project_team", "project_role", "department", "role"}:
        raise HTTPException(422, "Invalid principal type")
    if body.effect not in {"allow", "deny"}:
        raise HTTPException(422, "Invalid effect")
    bad = set(body.actions) - set(FILE_ACTIONS)
    if bad or not body.actions:
        raise HTTPException(422, "Invalid actions")
    if body.principal_type == "user" and not db.get(User, body.principal_id or 0):
        raise HTTPException(422, "User not found")
    target = db.execute(select(FileRecord).where(FileRecord.storage_root_id == body.root_id, FileRecord.rel_path == rel)).scalar_one_or_none()
    if rel and not target:
        raise HTTPException(404, "Path is not in the index")
    g = FilePermission(storage_root_id=body.root_id, rel_path=rel, is_folder=bool(target.is_dir) if target else True,
                       principal_type=body.principal_type, principal_id=body.principal_id,
                       principal_value=body.principal_value, actions=body.actions, effect=body.effect,
                       granted_by=p.id, note=body.note)
    db.add(g)
    audit(db, p.id, "file.permission_" + body.effect, "file", target.id if target else None,
          f"{body.effect} {','.join(body.actions)} on '{rel or '/'}' for {body.principal_type}:{body.principal_id or body.principal_value}",
          project_id=target.project_id if target else None, ip=client_ip(request))
    if body.principal_type == "user" and body.effect == "allow":
        notify(db, [body.principal_id], "file_access", f"File access granted: {target.name if target else 'storage root'}",
               ", ".join(body.actions), f"/files?file={target.id}" if target else "/files")
    db.commit()
    return row_dict(g)


@router.delete("/files/permissions/{gid}")
def revoke(gid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    g = get_or_404(db, FilePermission, gid, "Permission")
    if not _can_manage_path(db, p, g.storage_root_id, g.rel_path):
        raise HTTPException(403, "You cannot manage permissions here")
    db.delete(g)
    audit(db, p.id, "file.permission_revoke", "file_permission", gid, f"Revoked permission on '{g.rel_path or '/'}'")
    db.commit()
    return {"ok": True}


# ================================================================ access requests
class AccessReqIn(In):
    actions: list[str] = ["view", "preview", "download"]
    reason: str = ""


@router.post("/files/{fid}/request-access")
def request_access(fid: int, body: AccessReqIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Callable for files the user can see a reference to (e.g. a transfer) but cannot open."""
    f = get_or_404(db, FileRecord, fid, "File")
    from ..services.access import transfer_file_visible

    fa = FileAccess(db, p)
    if not (fa.can(f, "view") or transfer_file_visible(db, p.id, fid)):
        raise HTTPException(404, "File not found")
    r = AccessRequest(file_id=fid, user_id=p.id, actions=[a for a in body.actions if a in FILE_ACTIONS], reason=body.reason)
    db.add(r)
    approvers = []
    if f.project_id:
        pr = db.get(Project, f.project_id)
        if pr and pr.manager_id:
            approvers.append(pr.manager_id)
    from ..security.auth import load_permissions

    approvers += [u.id for u in db.execute(select(User).where(User.is_active.is_(True))).scalars()
                  if "files.admin" in load_permissions(db, u)]
    notify(db, approvers, "access_request", f"{user_label(db, p.id)} requests access to {f.name}", body.reason, "/approvals")
    db.commit()
    return {"id": r.id}


@router.get("/files/access-requests/pending")
def pending_requests(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    fa = FileAccess(db, p)
    out = []
    for r in db.execute(select(AccessRequest).where(AccessRequest.status == "pending")).scalars():
        f = db.get(FileRecord, r.file_id)
        if f and fa.can(f, "manage"):
            out.append({**row_dict(r), "file": {"id": f.id, "name": f.name, "rel_path": f.rel_path},
                        "user": user_brief(db, r.user_id)})
    return out


class DecideIn(In):
    approve: bool
    note: str = ""


@router.post("/files/access-requests/{rid}/decide")
def decide_request(rid: int, body: DecideIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    r = get_or_404(db, AccessRequest, rid, "Request")
    f = db.get(FileRecord, r.file_id)
    if not f or not FileAccess(db, p).can(f, "manage"):
        raise HTTPException(403, "Not permitted")
    r.status, r.decided_by = ("approved" if body.approve else "rejected"), p.id
    if body.approve:
        db.add(FilePermission(storage_root_id=f.storage_root_id, rel_path=f.rel_path, is_folder=f.is_dir,
                              principal_type="user", principal_id=r.user_id, actions=r.actions or ["view"],
                              granted_by=p.id, note=f"Access request #{rid}"))
    notify(db, [r.user_id], "access_decision", f"Access {'granted' if body.approve else 'declined'}: {f.name}", body.note,
           f"/files?file={f.id}")
    audit(db, p.id, "file.access_request_" + r.status, "file", f.id, f"Request #{rid} {r.status}")
    db.commit()
    return {"ok": True}
