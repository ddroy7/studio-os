"""Drawing register, internal file transfers and external transmittals (PDF + ZIP)."""
from __future__ import annotations

import io
import zipfile
from datetime import date, datetime

from fastapi import APIRouter
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import or_, select

from ..models import (Client, Consultant, Drawing, DrawingRevision, FileRecord, FileTransfer, FileVersion, Project,
                      Task, TransferAttachment, TransferRecipient, Transmittal, TransmittalDocument, User, utcnow)
from ..services import search as sx
from ..services.access import (FileAccess, can_approve_in_project, can_manage_project, ensure_project_view,
                               user_can_file, visible_project_ids)
from ..services.common import DISCIPLINES, TRANSFER_PURPOSES, get_setting, set_setting
from ..services.filesvc import make_snapshot, record_source_version, version_path
from .deps import (Depends, HTTPException, In, Principal, Session, apply, audit, current_principal, get_db, get_or_404,
                   notify, row_dict, user_brief, user_label)

router = APIRouter(prefix="/api", tags=["documents"])
DRAWING_STATES = ["wip", "shared", "under_review", "approved", "issued", "superseded", "archived"]


# ================================================================ drawing register
class DrawingIn(In):
    project_id: int | None = None
    drawing_number: str | None = None
    title: str | None = None
    discipline: str | None = None
    phase: str | None = None
    current_revision: str | None = None
    prepared_by: int | None = None
    checked_by: int | None = None
    issue_purpose: str | None = None
    file_id: int | None = None
    status: str | None = None
    related_task_ids: list[int] | None = None


def drawing_out(db: Session, d: Drawing) -> dict:
    out = row_dict(d)
    for k in ("prepared_by", "checked_by", "approved_by"):
        out[k + "_name"] = user_label(db, getattr(d, k))
    f = db.get(FileRecord, d.file_id) if d.file_id else None
    out["file"] = {"id": f.id, "name": f.name, "status": f.status} if f else None
    return out


@router.get("/drawings")
def list_drawings(project_id: int | None = None, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(Drawing).order_by(Drawing.project_id, Drawing.drawing_number)
    vis = visible_project_ids(db, p)
    if project_id:
        ensure_project_view(db, p, project_id)
        q = q.where(Drawing.project_id == project_id)
    elif vis is not None:
        q = q.where(Drawing.project_id.in_(vis or {-1}))
    return [drawing_out(db, d) for d in db.execute(q).scalars()]


@router.post("/drawings")
def create_drawing(body: DrawingIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    if not body.project_id or not body.drawing_number or not body.title:
        raise HTTPException(422, "Project, drawing number and title are required")
    ensure_project_view(db, p, body.project_id)
    if body.discipline and body.discipline not in DISCIPLINES:
        raise HTTPException(422, "Invalid discipline")
    if db.execute(select(Drawing.id).where(Drawing.project_id == body.project_id,
                                           Drawing.drawing_number == body.drawing_number)).first():
        raise HTTPException(409, "Drawing number already registered for this project")
    d = Drawing(prepared_by=p.id)
    apply(d, body.model_dump(exclude_unset=True))
    if d.status not in DRAWING_STATES:
        d.status = "wip"
    db.add(d)
    db.flush()
    db.add(DrawingRevision(drawing_id=d.id, revision=d.current_revision or "R00", status=d.status, file_id=d.file_id,
                           user_id=p.id, note="Registered"))
    sx.index_drawing(db, d)
    audit(db, p.id, "drawing.create", "drawing", d.id, f"{d.drawing_number} {d.title}", project_id=d.project_id)
    db.commit()
    return drawing_out(db, d)


@router.get("/drawings/{did}")
def get_drawing(did: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    d = get_or_404(db, Drawing, did, "Drawing")
    ensure_project_view(db, p, d.project_id)
    out = drawing_out(db, d)
    out["history"] = [{**row_dict(r), "user": user_label(db, r.user_id)} for r in db.execute(
        select(DrawingRevision).where(DrawingRevision.drawing_id == did).order_by(DrawingRevision.at)).scalars()]
    return out


class DrawingStateIn(In):
    status: str
    revision: str | None = None
    file_id: int | None = None
    issue_purpose: str = ""
    note: str = ""


@router.post("/drawings/{did}/state")
def drawing_state(did: int, body: DrawingStateIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Move a drawing through WIP → shared → under review → approved → issued. Issued records are append-only."""
    d = get_or_404(db, Drawing, did, "Drawing")
    ensure_project_view(db, p, d.project_id)
    if body.status not in DRAWING_STATES:
        raise HTTPException(422, "Invalid state")
    if body.status in {"approved", "issued", "superseded"} and not can_approve_in_project(db, p, d.project_id):
        raise HTTPException(403, "Only authorized reviewers can approve or issue drawings")
    if body.status == "approved" and d.prepared_by == p.id and not p.is_super:
        raise HTTPException(403, "You cannot approve a drawing you prepared")
    fid = body.file_id or d.file_id
    f = db.get(FileRecord, fid) if fid else None
    if f and not FileAccess(db, p).can(f, "view"):
        raise HTTPException(404, "File not found")
    version = None
    if f and body.status in {"approved", "under_review"}:
        version = record_source_version(db, f, p.id, f"Drawing {d.drawing_number} {body.status}")
    if f and body.status == "issued":
        version = make_snapshot(db, f, p.id, body.revision or d.current_revision, f"Issued {d.drawing_number}")
    if body.revision:
        d.current_revision = body.revision
    d.status = body.status
    d.file_id = fid
    if body.status == "approved":
        d.approved_by = p.id
    if body.status == "under_review":
        d.checked_by = d.checked_by or None
    if body.status == "issued":
        d.issue_date = date.today()
        d.issue_purpose = body.issue_purpose or d.issue_purpose
    db.add(DrawingRevision(drawing_id=did, revision=d.current_revision, status=body.status, file_id=fid,
                           file_version_id=version.id if version else None, sha256=version.sha256 if version else "",
                           issue_purpose=body.issue_purpose, note=body.note, user_id=p.id))
    audit(db, p.id, f"drawing.{body.status}", "drawing", did, f"{d.drawing_number} {d.current_revision} → {body.status}",
          project_id=d.project_id)
    db.commit()
    return drawing_out(db, d)


@router.get("/drawings/naming/suggest")
def suggest_name(project_id: int, discipline: str, number: str, rev: int = 0,
                 p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    from ..services.common import DISCIPLINE_CODES

    pr = ensure_project_view(db, p, project_id)
    pat = get_setting(db, "drawing_name_pattern") or "{project}-{discipline}-{number}-R{rev:02d}"
    proj = pr.code.replace("-", "")
    return {"suggested": pat.format(project=proj, discipline=DISCIPLINE_CODES.get(discipline, "GN"), number=number, rev=rev),
            "note": "Suggestion only. Existing filenames are never renamed."}


# ================================================================ internal transfers
class TransferIn(In):
    to: list[int] = []
    cc: list[int] = []
    project_id: int | None = None
    task_id: int | None = None
    subject: str = ""
    message: str = ""
    file_ids: list[int] = []
    purpose: str = "for_information"
    priority: str = "normal"
    ack_required: bool = True
    expires_on: date | None = None
    send: bool = True
    grant_access: bool = False  # explicit approved-sharing action for recipients lacking access


def transfer_out(db: Session, t: FileTransfer, p: Principal, detail: bool = False) -> dict:
    d = row_dict(t)
    d["sender"] = user_brief(db, t.sender_id)
    rc = list(db.execute(select(TransferRecipient).where(TransferRecipient.transfer_id == t.id)).scalars())
    d["recipients"] = [{**row_dict(r), "user": user_brief(db, r.user_id)} for r in rc]
    mine = next((r for r in rc if r.user_id == p.id), None)
    d["my_receipt"] = row_dict(mine) if mine else None
    pr = db.get(Project, t.project_id) if t.project_id else None
    d["project"] = {"id": pr.id, "code": pr.code, "name": pr.name} if pr else None
    atts = list(db.execute(select(TransferAttachment).where(TransferAttachment.transfer_id == t.id)).scalars())
    d["attachment_count"] = len(atts)
    if detail:
        fa = FileAccess(db, p)
        out = []
        for a in atts:
            f = db.get(FileRecord, a.file_id)
            acts = fa.actions_for(f) if f else set()
            changed = bool(f and a.sha256 and f.content_hash and f.content_hash != a.sha256)
            out.append({**row_dict(a), "can_download": "download" in acts, "can_preview": "preview" in acts,
                        "has_access": "view" in acts, "changed_since_sent": changed,
                        "category": f.category if f else "", "extension": f.extension if f else ""})
        d["attachments"] = out
    return d


@router.get("/transfers")
def list_transfers(box: str = "inbox", p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(FileTransfer).order_by(FileTransfer.updated_at.desc())
    if box == "sent":
        q = q.where(FileTransfer.sender_id == p.id, FileTransfer.status == "sent", FileTransfer.sender_archived.is_(False))
    elif box == "drafts":
        q = q.where(FileTransfer.sender_id == p.id, FileTransfer.status == "draft")
    else:
        rq = select(TransferRecipient.transfer_id).where(TransferRecipient.user_id == p.id)
        if box == "pending":
            rq = rq.where(TransferRecipient.acknowledged_at.is_(None), TransferRecipient.archived.is_(False))
        elif box == "acknowledged":
            rq = rq.where(TransferRecipient.acknowledged_at.is_not(None))
        elif box == "archived":
            rq = rq.where(TransferRecipient.archived.is_(True))
        else:  # inbox / received
            rq = rq.where(TransferRecipient.archived.is_(False))
        q = q.where(FileTransfer.id.in_(rq), FileTransfer.status == "sent")
        if box == "pending":
            q = q.where(FileTransfer.ack_required.is_(True))
    return [transfer_out(db, t, p) for t in db.execute(q.limit(500)).scalars()]


def _access_t(db: Session, p: Principal, tid: int) -> FileTransfer:
    t = get_or_404(db, FileTransfer, tid, "Transfer")
    is_rcpt = db.execute(select(TransferRecipient.id).where(TransferRecipient.transfer_id == tid,
                                                            TransferRecipient.user_id == p.id)).first()
    if t.sender_id != p.id and not (is_rcpt and t.status == "sent"):
        raise HTTPException(404, "Transfer not found")
    return t


@router.post("/transfers")
def create_transfer(body: TransferIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    if body.purpose not in TRANSFER_PURPOSES:
        raise HTTPException(422, "Invalid purpose")
    if body.send and (not body.to or not body.subject or not body.file_ids):
        raise HTTPException(422, "Recipient, subject and at least one file are required to send")
    if body.project_id:
        ensure_project_view(db, p, body.project_id)
    fa = FileAccess(db, p)
    files = []
    for fid in body.file_ids:
        f = db.get(FileRecord, fid)
        if not f or not fa.can(f, "view"):
            raise HTTPException(404, f"File {fid} not found")
        if not (fa.can(f, "download") or fa.can(f, "share")):
            raise HTTPException(403, f"You are not permitted to send '{f.name}'")
        files.append(f)
    recipients = [(u, "to") for u in dict.fromkeys(body.to)] + [(u, "cc") for u in dict.fromkeys(body.cc) if u not in body.to]
    for uid, _ in recipients:
        u = db.get(User, uid)
        if not u or not u.is_active:
            raise HTTPException(422, f"Recipient {uid} not found")
    # recipients without access: block unless sender explicitly grants (requires share permission)
    missing: list[tuple[int, FileRecord]] = [(uid, f) for uid, _ in recipients for f in files if not user_can_file(db, uid, f, "download")]
    if missing and body.send and not body.grant_access:
        names = sorted({f"{user_label(db, u)} → {f.name}" for u, f in missing})
        raise HTTPException(409, {"code": "recipient_access", "message": "Some recipients cannot open these files. "
                                  "Share access explicitly or remove them.", "items": names})
    if missing and body.grant_access:
        from ..models import FilePermission

        for uid, f in missing:
            if not fa.can(f, "share"):
                raise HTTPException(403, f"You cannot share '{f.name}'. Ask the project manager to grant access.")
            db.add(FilePermission(storage_root_id=f.storage_root_id, rel_path=f.rel_path, is_folder=False, principal_type="user",
                                  principal_id=uid, actions=["view", "preview", "download"], granted_by=p.id,
                                  note="Granted while sending a file transfer"))
            audit(db, p.id, "file.permission_allow", "file", f.id, f"Shared '{f.name}' with {user_label(db, uid)} via transfer",
                  project_id=f.project_id)
    t = FileTransfer(sender_id=p.id, project_id=body.project_id, task_id=body.task_id, subject=body.subject or "(no subject)",
                     message=body.message, purpose=body.purpose, priority=body.priority, ack_required=body.ack_required,
                     expires_on=body.expires_on, status="sent" if body.send else "draft",
                     sent_at=utcnow() if body.send else None)
    db.add(t)
    db.flush()
    for uid, kind in recipients:
        db.add(TransferRecipient(transfer_id=t.id, user_id=uid, kind=kind))
    formal = body.purpose in {"for_construction", "final_delivery"}
    for f in files:
        v = None
        try:
            v = make_snapshot(db, f, p.id, note=f"Transfer #{t.id}") if (formal and body.send) else \
                (record_source_version(db, f, p.id, f"Transfer #{t.id}") if body.send else None)
        except HTTPException:
            v = None
        db.add(TransferAttachment(transfer_id=t.id, file_id=f.id, file_version_id=v.id if v else None, name=f.name,
                                  size=f.size, modified_fs=f.modified_fs, revision=f.detected_revision,
                                  sha256=v.sha256 if v else f.content_hash))
    if body.send:
        notify(db, [u for u, _ in recipients], "file_transfer", f"Files from {user_label(db, p.id)}: {t.subject}",
               body.message[:200], f"/transfers/{t.id}")
        audit(db, p.id, "transfer.send", "transfer", t.id, f"'{t.subject}' to {', '.join(user_label(db, u) for u, _ in recipients)} "
              f"({len(files)} file(s))", project_id=t.project_id)
    db.commit()
    return {"id": t.id, "status": t.status}


@router.get("/transfers/{tid}")
def get_transfer(tid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = _access_t(db, p, tid)
    r = db.execute(select(TransferRecipient).where(TransferRecipient.transfer_id == tid, TransferRecipient.user_id == p.id)).scalar_one_or_none()
    if r and not r.read_at:
        r.read_at = utcnow()
        db.commit()
    return transfer_out(db, t, p, detail=True)


class AckIn(In):
    note: str = ""


@router.post("/transfers/{tid}/acknowledge")
def acknowledge(tid: int, body: AckIn | None = None, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    note = (body.note if body else "").strip()[:500]
    t = _access_t(db, p, tid)
    r = db.execute(select(TransferRecipient).where(TransferRecipient.transfer_id == tid, TransferRecipient.user_id == p.id)).scalar_one_or_none()
    if not r:
        raise HTTPException(403, "Only recipients can acknowledge")
    if not r.acknowledged_at:
        r.acknowledged_at = utcnow()
        r.read_at = r.read_at or r.acknowledged_at
        notify(db, [t.sender_id], "file_transfer_ack", f"{user_label(db, p.id)} acknowledged: {t.subject}", note, f"/transfers/{tid}")
        audit(db, p.id, "transfer.acknowledge", "transfer", tid, f"Acknowledged '{t.subject}'" + (f": {note}" if note else ""),
              project_id=t.project_id)
        db.commit()
    return {"ok": True, "acknowledged_at": r.acknowledged_at.isoformat() + "Z"}


@router.post("/transfers/{tid}/archive")
def archive_transfer(tid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = _access_t(db, p, tid)
    if t.sender_id == p.id:
        t.sender_archived = True
    r = db.execute(select(TransferRecipient).where(TransferRecipient.transfer_id == tid, TransferRecipient.user_id == p.id)).scalar_one_or_none()
    if r:
        r.archived = True
    db.commit()
    return {"ok": True}


@router.post("/transfers/{tid}/send")
def send_draft(tid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = _access_t(db, p, tid)
    if t.sender_id != p.id or t.status != "draft":
        raise HTTPException(409, "Not a draft")
    rc = [r.user_id for r in db.execute(select(TransferRecipient).where(TransferRecipient.transfer_id == tid)).scalars()]
    atts = list(db.execute(select(TransferAttachment).where(TransferAttachment.transfer_id == tid)).scalars())
    if not rc or not atts:
        raise HTTPException(422, "Add recipients and files before sending")
    for a in atts:
        f = db.get(FileRecord, a.file_id)
        for uid in rc:
            if f and not user_can_file(db, uid, f, "download"):
                raise HTTPException(409, f"{user_label(db, uid)} cannot open {f.name}. Share access first.")
        if f:
            try:
                v = record_source_version(db, f, p.id, f"Transfer #{tid}")
                a.file_version_id, a.sha256 = v.id, v.sha256
            except HTTPException:
                pass
    t.status, t.sent_at = "sent", utcnow()
    notify(db, rc, "file_transfer", f"Files from {user_label(db, p.id)}: {t.subject}", t.message[:200], f"/transfers/{tid}")
    audit(db, p.id, "transfer.send", "transfer", tid, f"Sent draft '{t.subject}'", project_id=t.project_id)
    db.commit()
    return {"ok": True}


# ================================================================ external transmittals
class TDocIn(In):
    file_id: int | None = None
    drawing_id: int | None = None
    drawing_number: str = ""
    title: str = ""
    revision: str = ""
    file_format: str = ""
    copies: int = 1
    remarks: str = ""


class TransmittalIn(In):
    project_id: int
    organization: str = ""
    recipient_name: str = ""
    recipient_contact: str = ""
    consultant_id: int | None = None
    client_id: int | None = None
    subject: str
    purpose: str = "for_information"
    issue_date: date | None = None
    remarks: str = ""
    delivery_method: str = ""
    documents: list[TDocIn] = []


def transmittal_out(db: Session, t: Transmittal, detail: bool = False) -> dict:
    d = row_dict(t)
    pr = db.get(Project, t.project_id)
    d["project"] = {"id": pr.id, "code": pr.code, "name": pr.name} if pr else None
    d["sender_name"] = user_label(db, t.sender_id)
    d["approved_by_name"] = user_label(db, t.approved_by)
    docs = list(db.execute(select(TransmittalDocument).where(TransmittalDocument.transmittal_id == t.id)).scalars())
    d["document_count"] = len(docs)
    if detail:
        d["documents"] = []
        for x in docs:
            xd = row_dict(x)
            if x.snapshot_version_id:
                v = db.get(FileVersion, x.snapshot_version_id)
                xd["snapshot"] = v and {"id": v.id, "sha256": v.sha256, "size": v.size, "name": v.original_name}
            d["documents"].append(xd)
    return d


def _next_transmittal_no(db: Session, project: Project) -> str:
    seq = int(get_setting(db, "transmittal_seq") or 0) + 1
    set_setting(db, "transmittal_seq", seq)
    return f"TR-{project.code}-{seq:04d}"


@router.get("/transmittals")
def list_transmittals(project_id: int | None = None, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(Transmittal).order_by(Transmittal.id.desc())
    vis = visible_project_ids(db, p)
    if project_id:
        ensure_project_view(db, p, project_id)
        q = q.where(Transmittal.project_id == project_id)
    elif vis is not None:
        q = q.where(Transmittal.project_id.in_(vis or {-1}))
    return [transmittal_out(db, t) for t in db.execute(q).scalars()]


@router.post("/transmittals")
def create_transmittal(body: TransmittalIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    pr = ensure_project_view(db, p, body.project_id)
    if not (can_manage_project(db, p, pr.id) or p.has("transmittals.approve")):
        from ..services.access import project_role

        if project_role(db, p, pr.id) is None:
            raise HTTPException(403, "Not permitted")
    fa = FileAccess(db, p)
    t = Transmittal(number=_next_transmittal_no(db, pr), sender_id=p.id, status="draft",
                    **body.model_dump(exclude={"documents"}))
    if not t.issue_date:
        t.issue_date = date.today()
    db.add(t)
    db.flush()
    for doc in body.documents:
        if doc.file_id:
            f = db.get(FileRecord, doc.file_id)
            if not f or not fa.can(f, "view"):
                raise HTTPException(404, f"File {doc.file_id} not found")
            doc.file_format = doc.file_format or f.extension.upper()
            doc.title = doc.title or f.name
            doc.revision = doc.revision or f.detected_revision
        if doc.drawing_id:
            dr = db.get(Drawing, doc.drawing_id)
            if dr and dr.project_id == pr.id:
                doc.drawing_number = doc.drawing_number or dr.drawing_number
                doc.title = doc.title or dr.title
                doc.revision = doc.revision or dr.current_revision
                doc.file_id = doc.file_id or dr.file_id
        db.add(TransmittalDocument(transmittal_id=t.id, **doc.model_dump()))
    audit(db, p.id, "transmittal.create", "transmittal", t.id, f"{t.number} drafted", project_id=pr.id)
    db.commit()
    return transmittal_out(db, t, True)


@router.get("/transmittals/{tid}")
def get_transmittal(tid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = get_or_404(db, Transmittal, tid, "Transmittal")
    ensure_project_view(db, p, t.project_id)
    return transmittal_out(db, t, True)


@router.post("/transmittals/{tid}/submit")
def submit_transmittal(tid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = get_or_404(db, Transmittal, tid, "Transmittal")
    ensure_project_view(db, p, t.project_id)
    if t.status != "draft":
        raise HTTPException(409, "Only drafts can be submitted")
    t.status = "pending_approval"
    from ..security.auth import load_permissions

    approvers = [u.id for u in db.execute(select(User).where(User.is_active.is_(True))).scalars()
                 if "transmittals.approve" in load_permissions(db, u) and u.id != p.id]
    notify(db, approvers, "transmittal_approval", f"Transmittal awaiting approval: {t.number}", t.subject, f"/transmittals/{tid}")
    db.commit()
    return {"ok": True}


@router.post("/transmittals/{tid}/approve")
def approve_transmittal(tid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Approving freezes immutable snapshots (with SHA-256) of every listed file."""
    t = get_or_404(db, Transmittal, tid, "Transmittal")
    ensure_project_view(db, p, t.project_id)
    if not p.has("transmittals.approve"):
        raise HTTPException(403, "Only authorized users may approve external issues")
    if t.status not in {"draft", "pending_approval"}:
        raise HTTPException(409, f"Transmittal is {t.status}")
    for doc in db.execute(select(TransmittalDocument).where(TransmittalDocument.transmittal_id == tid)).scalars():
        v = None
        if doc.file_id and not doc.snapshot_version_id:
            f = db.get(FileRecord, doc.file_id)
            if f:
                v = make_snapshot(db, f, p.id, doc.revision, f"Transmittal {t.number}")
                doc.snapshot_version_id = v.id
        if doc.drawing_id:
            dr = db.get(Drawing, doc.drawing_id)
            if dr:
                dr.status, dr.issue_date, dr.issue_purpose = "issued", t.issue_date, t.purpose
                db.add(DrawingRevision(drawing_id=dr.id, revision=doc.revision or dr.current_revision, status="issued",
                                       file_id=doc.file_id, file_version_id=doc.snapshot_version_id,
                                       sha256=v.sha256 if v else "", issue_purpose=t.purpose,
                                       note=f"Issued via {t.number}", user_id=p.id))
    t.status, t.approved_by, t.approved_at = "approved", p.id, utcnow()
    audit(db, p.id, "transmittal.approve", "transmittal", tid, f"{t.number} approved; snapshots frozen", project_id=t.project_id)
    db.commit()
    return transmittal_out(db, t, True)


class DeliveryIn(In):
    delivery_method: str
    confirmation: str = ""
    delivered_on: date | None = None  # when the documents were actually handed over / sent (default: now)


@router.post("/transmittals/{tid}/delivered")
def record_delivery(tid: int, body: DeliveryIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Records a manual delivery. The system does not send email."""
    t = get_or_404(db, Transmittal, tid, "Transmittal")
    ensure_project_view(db, p, t.project_id)
    if t.status not in {"approved", "issued"}:
        raise HTTPException(409, "Approve the transmittal before recording delivery")
    when = datetime.combine(body.delivered_on, datetime.min.time()) if body.delivered_on else utcnow()
    t.status, t.delivery_method, t.delivered_at, t.delivery_confirmation = "issued", body.delivery_method, when, body.confirmation
    audit(db, p.id, "transmittal.delivered", "transmittal", tid, f"{t.number} delivered by {body.delivery_method}",
          project_id=t.project_id)
    db.commit()
    return {"ok": True}


@router.get("/transmittals/{tid}/pdf")
def transmittal_pdf(tid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = get_or_404(db, Transmittal, tid, "Transmittal")
    ensure_project_view(db, p, t.project_id)
    from ..reports.pdf import transmittal_pdf as render

    data = render(db, t)
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{t.number}.pdf"'})


@router.get("/transmittals/{tid}/zip")
def transmittal_zip(tid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    t = get_or_404(db, Transmittal, tid, "Transmittal")
    ensure_project_view(db, p, t.project_id)
    if t.status not in {"approved", "issued"}:
        raise HTTPException(409, "ZIP export is available after approval")
    from ..reports.pdf import transmittal_pdf as render

    fa = FileAccess(db, p)
    if not p.has("transmittals.approve"):
        for doc in db.execute(select(TransmittalDocument).where(TransmittalDocument.transmittal_id == tid)).scalars():
            f = db.get(FileRecord, doc.file_id) if doc.file_id else None
            if f and not fa.can(f, "download"):
                raise HTTPException(403, "You are not allowed to download every document in this transmittal")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(f"{t.number}.pdf", render(db, t))
        manifest = ["file,revision,sha256"]
        for doc in db.execute(select(TransmittalDocument).where(TransmittalDocument.transmittal_id == tid)).scalars():
            if doc.snapshot_version_id:
                v = db.get(FileVersion, doc.snapshot_version_id)
                z.write(version_path(v), arcname=f"documents/{v.original_name}")
                manifest.append(f"{v.original_name},{doc.revision},{v.sha256}")
        z.writestr("MANIFEST.csv", "\n".join(manifest))
    audit(db, p.id, "transmittal.zip", "transmittal", tid, f"{t.number} ZIP exported", project_id=t.project_id)
    db.commit()
    return Response(buf.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{t.number}.zip"'})
