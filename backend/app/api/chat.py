"""Local messenger: channels, messages, read receipts, pins, search, WebSocket push.

Privacy: there is no administrator endpoint to browse other people's conversations. Every
operation checks channel membership. See docs/SECURITY.md (messaging retention & exceptional access).
"""
from __future__ import annotations

import asyncio
import json
import re

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import func, select

from ..db import SessionLocal
from ..messaging.hub import hub
from ..models import (ChatChannel, ChatMember, ChatMessage, Department, Employee, FileRecord, MessageAttachment, Project,
                      ProjectMember, Task, User, utcnow)
from ..security.auth import SESSION_COOKIE, resolve_session
from ..services import search as sx
from ..services.access import FileAccess, ensure_task_view, is_channel_member
from .deps import (Depends, HTTPException, In, Principal, Session, audit, current_principal, get_db, get_or_404, notify,
                   row_dict, user_brief, user_label)

router = APIRouter(prefix="/api", tags=["chat"])


def member_ids(db: Session, channel_id: int) -> list[int]:
    return list(db.execute(select(ChatMember.user_id).where(ChatMember.channel_id == channel_id)).scalars())


def ensure_member(db: Session, p: Principal, channel_id: int) -> ChatChannel:
    ch = db.get(ChatChannel, channel_id)
    if not ch or not is_channel_member(db, p.id, channel_id):
        raise HTTPException(404, "Conversation not found")
    return ch


def ensure_project_channel(db: Session, pr: Project) -> ChatChannel:
    ch = db.execute(select(ChatChannel).where(ChatChannel.kind == "project", ChatChannel.project_id == pr.id)).scalar_one_or_none()
    if ch is None:
        ch = ChatChannel(kind="project", name=f"{pr.code} · {pr.name}", project_id=pr.id, is_demo=pr.is_demo)
        db.add(ch)
        db.flush()
    want = set(db.execute(select(ProjectMember.user_id).where(ProjectMember.project_id == pr.id)).scalars())
    if pr.manager_id:
        want.add(pr.manager_id)
    have = set(member_ids(db, ch.id))
    for uid in want - have:
        db.add(ChatMember(channel_id=ch.id, user_id=uid))
    return ch


def ensure_announcements(db: Session) -> ChatChannel:
    ch = db.execute(select(ChatChannel).where(ChatChannel.kind == "announcement")).scalar_one_or_none()
    if ch is None:
        ch = ChatChannel(kind="announcement", name="Office announcements")
        db.add(ch)
        db.flush()
    have = set(member_ids(db, ch.id))
    for uid in db.execute(select(User.id).where(User.is_active.is_(True))).scalars():
        if uid not in have:
            db.add(ChatMember(channel_id=ch.id, user_id=uid))
    return ch


def channel_out(db: Session, ch: ChatChannel, uid: int) -> dict:
    m = db.execute(select(ChatMember).where(ChatMember.channel_id == ch.id, ChatMember.user_id == uid)).scalar_one_or_none()
    last = db.execute(select(ChatMessage).where(ChatMessage.channel_id == ch.id, ChatMessage.deleted.is_(False))
                      .order_by(ChatMessage.id.desc()).limit(1)).scalar_one_or_none()
    unread = db.execute(select(func.count(ChatMessage.id)).where(
        ChatMessage.channel_id == ch.id, ChatMessage.id > (m.last_read_message_id if m else 0),
        ChatMessage.user_id != uid, ChatMessage.deleted.is_(False))).scalar()
    name = ch.name
    other = None
    if ch.kind == "direct":
        others = [x for x in member_ids(db, ch.id) if x != uid]
        other = user_brief(db, others[0]) if others else None
        name = other["name"] if other else "Direct message"
    return {"id": ch.id, "kind": ch.kind, "name": name, "project_id": ch.project_id, "task_id": ch.task_id,
            "unread": unread, "other_user": other,
            "last_message": {"body": last.body[:120], "at": last.created_at.isoformat() + "Z",
                             "user": user_label(db, last.user_id)} if last else None,
            "member_count": len(member_ids(db, ch.id))}


@router.get("/chat/channels")
def channels(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_announcements(db)
    db.commit()
    ids = db.execute(select(ChatMember.channel_id).where(ChatMember.user_id == p.id)).scalars().all()
    chs = db.execute(select(ChatChannel).where(ChatChannel.id.in_(ids or [-1]), ChatChannel.archived.is_(False))).scalars()
    out = [channel_out(db, c, p.id) for c in chs]
    out.sort(key=lambda c: (c["last_message"] or {}).get("at", ""), reverse=True)
    return out


class DirectIn(In):
    user_id: int


@router.post("/chat/direct")
def open_direct(body: DirectIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    other = db.get(User, body.user_id)
    if not other or not other.is_active or other.id == p.id:
        raise HTTPException(422, "Choose another active colleague")
    key = f"{min(p.id, other.id)}:{max(p.id, other.id)}"
    ch = db.execute(select(ChatChannel).where(ChatChannel.direct_key == key)).scalar_one_or_none()
    if ch is None:
        ch = ChatChannel(kind="direct", direct_key=key, created_by=p.id)
        db.add(ch)
        db.flush()
        db.add_all([ChatMember(channel_id=ch.id, user_id=p.id), ChatMember(channel_id=ch.id, user_id=other.id)])
        db.commit()
    return channel_out(db, ch, p.id)


class GroupIn(In):
    name: str
    user_ids: list[int] = []
    kind: str = "group"  # group|department|task
    department_id: int | None = None
    task_id: int | None = None


@router.post("/chat/groups")
def create_group(body: GroupIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    members = set(body.user_ids) | {p.id}
    if body.kind == "department":
        if not p.has("employees.manage"):
            raise HTTPException(403, "Only administrators create department channels")
        dep = get_or_404(db, Department, body.department_id or 0, "Department")
        members |= set(db.execute(select(Employee.user_id).where(Employee.department_id == dep.id,
                                                                 Employee.user_id.is_not(None))).scalars())
    elif body.kind == "task":
        t = ensure_task_view(db, p, body.task_id or 0)
        existing = db.execute(select(ChatChannel).where(ChatChannel.kind == "task", ChatChannel.task_id == t.id)).scalar_one_or_none()
        if existing:
            if not is_channel_member(db, p.id, existing.id):
                db.add(ChatMember(channel_id=existing.id, user_id=p.id))
                db.commit()
            return channel_out(db, existing, p.id)
        from ..services.access import active_assignee_ids

        members |= active_assignee_ids(db, t.id) | {x for x in (t.reviewer_id, t.assigned_by) if x}
    elif body.kind != "group":
        raise HTTPException(422, "Invalid channel kind")
    for uid in members:
        u = db.get(User, uid)
        if not u or not u.is_active:
            raise HTTPException(422, f"User {uid} not found")
    ch = ChatChannel(kind=body.kind, name=body.name[:160], department_id=body.department_id, task_id=body.task_id, created_by=p.id)
    db.add(ch)
    db.flush()
    for uid in members:
        db.add(ChatMember(channel_id=ch.id, user_id=uid, role="owner" if uid == p.id else "member"))
    db.commit()
    return channel_out(db, ch, p.id)


def message_out(db: Session, m: ChatMessage, fa: FileAccess | None = None) -> dict:
    d = {"id": m.id, "channel_id": m.channel_id, "user": user_brief(db, m.user_id), "body": "" if m.deleted else m.body,
         "reply_to_id": m.reply_to_id, "mentions": m.mentions, "pinned": m.pinned, "deleted": m.deleted,
         "created_at": m.created_at.isoformat() + "Z", "edited_at": m.edited_at.isoformat() + "Z" if m.edited_at else None}
    atts = []
    for a in db.execute(select(MessageAttachment).where(MessageAttachment.message_id == m.id)).scalars():
        f = db.get(FileRecord, a.file_id)
        if f:
            ok = fa.can(f, "view") if fa else False
            atts.append({"file_id": f.id, "name": f.name if ok else "(restricted file)", "has_access": ok,
                         "can_download": fa.can(f, "download") if fa and ok else False})
    d["attachments"] = atts
    if m.reply_to_id:
        r = db.get(ChatMessage, m.reply_to_id)
        d["reply_to"] = {"id": r.id, "body": r.body[:100], "user": user_label(db, r.user_id)} if r and r.channel_id == m.channel_id else None
    return d


@router.get("/chat/channels/{cid}/messages")
def messages(cid: int, after_id: int = 0, before_id: int | None = None, limit: int = 50,
             p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """after_id supports missed-message retrieval after reconnecting."""
    ensure_member(db, p, cid)
    q = select(ChatMessage).where(ChatMessage.channel_id == cid)
    if after_id:
        q = q.where(ChatMessage.id > after_id).order_by(ChatMessage.id).limit(min(limit, 500))
        rows = list(db.execute(q).scalars())
    else:
        if before_id:
            q = q.where(ChatMessage.id < before_id)
        rows = list(reversed(list(db.execute(q.order_by(ChatMessage.id.desc()).limit(min(limit, 200))).scalars())))
    fa = FileAccess(db, p)
    reads = {m.user_id: m.last_read_message_id for m in db.execute(select(ChatMember).where(ChatMember.channel_id == cid)).scalars()}
    return {"messages": [message_out(db, m, fa) for m in rows],
            "read_receipts": [{"user": user_brief(db, u), "last_read_message_id": r} for u, r in reads.items() if u != p.id]}


class MessageIn(In):
    body: str
    reply_to_id: int | None = None
    file_ids: list[int] = []


def _post(db: Session, p: Principal, ch: ChatChannel, body: MessageIn) -> ChatMessage:
    text = body.body.strip()
    if not text and not body.file_ids:
        raise HTTPException(422, "Empty message")
    if ch.kind == "announcement" and not p.has("announcements.post"):
        raise HTTPException(403, "Only authorized staff can post announcements")
    if body.reply_to_id:
        r = db.get(ChatMessage, body.reply_to_id)
        if not r or r.channel_id != ch.id:
            raise HTTPException(422, "Invalid reply")
    fa = FileAccess(db, p)
    for fid in body.file_ids:
        f = db.get(FileRecord, fid)
        if not f or not fa.can(f, "view"):
            raise HTTPException(404, f"File {fid} not found")
    members = member_ids(db, ch.id)
    mentioned = []
    for handle in set(re.findall(r"@([\w.\-]+)", text)):
        u = db.execute(select(User).where(User.username == handle.lower())).scalar_one_or_none()
        if u and u.id in members:
            mentioned.append(u.id)
    m = ChatMessage(channel_id=ch.id, user_id=p.id, body=text[:8000], reply_to_id=body.reply_to_id, mentions=mentioned)
    db.add(m)
    db.flush()
    for fid in body.file_ids:
        db.add(MessageAttachment(message_id=m.id, file_id=fid))
    mem = db.execute(select(ChatMember).where(ChatMember.channel_id == ch.id, ChatMember.user_id == p.id)).scalar_one()
    mem.last_read_message_id = m.id
    sx.index_message(db, m)
    title = ch.name if ch.kind != "direct" else user_label(db, p.id)
    notify(db, mentioned, "mention", f"{user_label(db, p.id)} mentioned you", text[:140], f"/messenger?channel={ch.id}")
    db.commit()
    hub.broadcast_channel_threadsafe(members, {"type": "message", "channel_id": ch.id, "message_id": m.id,
                                               "preview": text[:120], "from": user_label(db, p.id), "title": title,
                                               "from_id": p.id})
    return m


@router.post("/chat/channels/{cid}/messages")
def post_message(cid: int, body: MessageIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ch = ensure_member(db, p, cid)
    m = _post(db, p, ch, body)
    return message_out(db, m, FileAccess(db, p))


@router.post("/chat/channels/{cid}/read")
def mark_read(cid: int, message_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_member(db, p, cid)
    mem = db.execute(select(ChatMember).where(ChatMember.channel_id == cid, ChatMember.user_id == p.id)).scalar_one()
    latest = db.execute(select(func.max(ChatMessage.id)).where(ChatMessage.channel_id == cid)).scalar() or 0
    mem.last_read_message_id = max(mem.last_read_message_id, min(message_id, latest))
    db.commit()
    hub.broadcast_channel_threadsafe(member_ids(db, cid), {"type": "read", "channel_id": cid, "user_id": p.id,
                                                           "last_read_message_id": mem.last_read_message_id})
    return {"ok": True}


@router.post("/chat/messages/{mid}/pin")
def pin(mid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    m = get_or_404(db, ChatMessage, mid, "Message")
    ensure_member(db, p, m.channel_id)
    m.pinned = not m.pinned
    db.commit()
    hub.broadcast_channel_threadsafe(member_ids(db, m.channel_id), {"type": "pin", "channel_id": m.channel_id, "message_id": mid})
    return {"pinned": m.pinned}


@router.delete("/chat/messages/{mid}")
def delete_message(mid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    m = get_or_404(db, ChatMessage, mid, "Message")
    ensure_member(db, p, m.channel_id)
    if m.user_id != p.id:
        raise HTTPException(403, "You can delete only your own messages")
    m.deleted, m.body = True, ""
    sx.remove(db, "message", mid)
    db.commit()
    hub.broadcast_channel_threadsafe(member_ids(db, m.channel_id), {"type": "message_deleted", "channel_id": m.channel_id,
                                                                    "message_id": mid})
    return {"ok": True}


@router.get("/chat/channels/{cid}/pinned")
def pinned(cid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_member(db, p, cid)
    fa = FileAccess(db, p)
    return [message_out(db, m, fa) for m in db.execute(select(ChatMessage).where(
        ChatMessage.channel_id == cid, ChatMessage.pinned.is_(True), ChatMessage.deleted.is_(False))).scalars()]


@router.get("/chat/channels/{cid}/members")
def members(cid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ensure_member(db, p, cid)
    online = set(hub.online_user_ids())
    return [{**user_brief(db, m.user_id), "online": m.user_id in online, "last_read_message_id": m.last_read_message_id}
            for m in db.execute(select(ChatMember).where(ChatMember.channel_id == cid)).scalars()]


@router.get("/chat/search")
def search_messages(q: str, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ids = db.execute(select(ChatMember.channel_id).where(ChatMember.user_id == p.id)).scalars().all()
    rows = db.execute(select(ChatMessage).where(ChatMessage.channel_id.in_(ids or [-1]), ChatMessage.deleted.is_(False),
                                                ChatMessage.body.ilike(f"%{q}%")).order_by(ChatMessage.id.desc()).limit(50)).scalars()
    return [message_out(db, m) for m in rows]


@router.get("/chat/unread")
def unread_total(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    total = 0
    for m in db.execute(select(ChatMember).where(ChatMember.user_id == p.id)).scalars():
        total += db.execute(select(func.count(ChatMessage.id)).where(
            ChatMessage.channel_id == m.channel_id, ChatMessage.id > m.last_read_message_id,
            ChatMessage.user_id != p.id, ChatMessage.deleted.is_(False))).scalar()
    return {"unread": total}


# ---------------------------------------------------------------- WebSocket
@router.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    """Authenticated by the session cookie. Client may send {"type":"subscribe","channel_id":N};
    subscriptions are validated against chat_members and rejected otherwise."""
    origin = ws.headers.get("origin", "")
    host = ws.headers.get("host", "")
    if origin and host and origin.split("://", 1)[-1] != host:
        await ws.close(code=4403)
        return
    db = SessionLocal()
    try:
        p = resolve_session(db, ws.cookies.get(SESSION_COOKIE))
    finally:
        db.close()
    if p is None or p.user.must_change_password:
        await ws.close(code=4401)
        return
    await ws.accept()
    hub.bind_loop(asyncio.get_running_loop())
    await hub.connect(p.id, ws)
    try:
        await ws.send_text(json.dumps({"type": "hello", "user_id": p.id}))
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            kind = msg.get("type")
            if kind == "ping":
                await ws.send_text(json.dumps({"type": "pong"}))
            elif kind == "subscribe":
                cid = int(msg.get("channel_id") or 0)
                db = SessionLocal()
                try:
                    ok = is_channel_member(db, p.id, cid)
                finally:
                    db.close()
                if ok:
                    hub.subscriptions[ws].add(cid)
                    await ws.send_text(json.dumps({"type": "subscribed", "channel_id": cid}))
                else:
                    await ws.send_text(json.dumps({"type": "error", "code": "forbidden", "channel_id": cid}))
            elif kind == "typing":
                cid = int(msg.get("channel_id") or 0)
                if cid in hub.subscriptions.get(ws, set()):
                    db = SessionLocal()
                    try:
                        ids = member_ids(db, cid)
                    finally:
                        db.close()
                    await hub.send_channel([i for i in ids if i != p.id], {"type": "typing", "channel_id": cid, "user_id": p.id})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        hub.disconnect(p.id, ws)
