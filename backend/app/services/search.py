"""SQLite FTS5 search index with authorization applied before results leave the server."""
from __future__ import annotations

import re

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from ..models import (ChatMember, ChatMessage, Client, Consultant, Drawing, Employee, FileRecord, Meeting, Project,
                      Task, User)
from ..security.auth import Principal
from .access import FileAccess, can_view_task, visible_project_ids

FTS_DDL = ("CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5("
           "entity_type UNINDEXED, entity_id UNINDEXED, project_id UNINDEXED, title, body, "
           "tokenize='unicode61 remove_diacritics 2')")


def _put(db: Session, etype: str, eid: int, project_id: int | None, title: str, body: str = "") -> None:
    db.execute(text("DELETE FROM search_index WHERE entity_type=:t AND entity_id=:i"), {"t": etype, "i": eid})
    db.execute(text("INSERT INTO search_index(entity_type, entity_id, project_id, title, body) VALUES (:t,:i,:p,:ti,:b)"),
               {"t": etype, "i": eid, "p": project_id, "ti": title or "", "b": body or ""})


def remove(db: Session, etype: str, eid: int) -> None:
    db.execute(text("DELETE FROM search_index WHERE entity_type=:t AND entity_id=:i"), {"t": etype, "i": eid})


def index_project(db: Session, p: Project) -> None:
    aliases = " ".join(a.alias for a in p.aliases)
    _put(db, "project", p.id, p.id, f"{p.code} {p.name}", f"{aliases} {p.location} {p.description} {' '.join(p.tags or [])}")


def index_task(db: Session, t: Task) -> None:
    _put(db, "task", t.id, t.project_id, t.title, t.description)


def index_employee(db: Session, e: Employee) -> None:
    _put(db, "employee", e.id, None, f"{e.full_name} {e.preferred_name}", f"{e.designation} {' '.join(e.skills or [])}")


def index_client(db: Session, c: Client) -> None:
    _put(db, "client", c.id, None, c.name, f"{c.contact_person} {c.requirements}")


def index_consultant(db: Session, c: Consultant) -> None:
    _put(db, "consultant", c.id, None, c.name, f"{c.category} {c.expertise} {c.contact_person}")


def index_meeting(db: Session, m: Meeting) -> None:
    _put(db, "meeting", m.id, m.project_id, m.title, f"{m.agenda} {m.minutes} {m.decisions}")


def index_drawing(db: Session, d: Drawing) -> None:
    _put(db, "drawing", d.id, d.project_id, f"{d.drawing_number} {d.title}", d.discipline)


def index_message(db: Session, m: ChatMessage) -> None:
    _put(db, "message", m.id, None, "", m.body)


def index_files(db: Session, root_id: int) -> None:
    db.execute(text("DELETE FROM search_index WHERE entity_type='file' AND entity_id IN "
                    "(SELECT id FROM file_records WHERE storage_root_id=:r)"), {"r": root_id})
    rows = db.execute(select(FileRecord.id, FileRecord.project_id, FileRecord.name, FileRecord.rel_path)
                      .where(FileRecord.storage_root_id == root_id, FileRecord.status == "active")).all()
    for fid, pid, name, rel in rows:
        db.execute(text("INSERT INTO search_index(entity_type, entity_id, project_id, title, body) VALUES ('file',:i,:p,:t,:b)"),
                   {"i": fid, "p": pid, "t": name, "b": rel.replace("/", " ").replace("_", " ")})


def rebuild(db: Session) -> None:
    db.execute(text("DELETE FROM search_index"))
    for p in db.execute(select(Project)).scalars():
        index_project(db, p)
    for t in db.execute(select(Task)).scalars():
        index_task(db, t)
    for e in db.execute(select(Employee)).scalars():
        index_employee(db, e)
    for c in db.execute(select(Client)).scalars():
        index_client(db, c)
    for c in db.execute(select(Consultant)).scalars():
        index_consultant(db, c)
    for m in db.execute(select(Meeting)).scalars():
        index_meeting(db, m)
    for d in db.execute(select(Drawing)).scalars():
        index_drawing(db, d)
    for m in db.execute(select(ChatMessage).where(ChatMessage.deleted.is_(False))).scalars():
        index_message(db, m)
    from ..models import StorageRoot

    for r in db.execute(select(StorageRoot.id)).scalars():
        index_files(db, r)


def _fts_query(q: str) -> str:
    tokens = re.findall(r"[\wঀ-৿]+", q)
    return " ".join(f'"{t}"*' for t in tokens[:8])


def search(db: Session, p: Principal, q: str, limit: int = 40) -> list[dict]:
    fq = _fts_query(q)
    if not fq:
        return []
    rows = db.execute(text("SELECT entity_type, entity_id, project_id, title, snippet(search_index, 4, '[', ']', '…', 8) "
                           "FROM search_index WHERE search_index MATCH :q ORDER BY rank LIMIT 400"), {"q": fq}).all()
    vis = visible_project_ids(db, p)
    fa = FileAccess(db, p)
    member_channels = None
    out: list[dict] = []
    for etype, eid, pid, title, snip in rows:
        eid = int(eid)
        item = None
        if etype == "project":
            if vis is None or eid in vis:
                pr = db.get(Project, eid)
                item = pr and {"title": f"{pr.code} · {pr.name}", "link": f"/projects/{eid}"}
        elif etype == "task":
            t = db.get(Task, eid)
            if t and can_view_task(db, p, t):
                item = {"title": t.title, "link": f"/tasks/{eid}"}
        elif etype == "file":
            f = db.get(FileRecord, eid)
            if f and fa.can(f, "view"):
                item = {"title": f.name, "link": f"/files?file={eid}", "sub": f.rel_path}
        elif etype == "drawing":
            d = db.get(Drawing, eid)
            if d and (vis is None or d.project_id in vis):
                item = {"title": f"{d.drawing_number} {d.title}", "link": f"/projects/{d.project_id}?tab=drawings"}
        elif etype == "employee":
            # names/designations form the office directory visible to all staff; private HR fields are never indexed
            e = db.get(Employee, eid)
            item = e and {"title": e.full_name, "link": f"/employees/{eid}", "sub": e.designation}
        elif etype == "client":
            if p.has("clients.view"):
                c = db.get(Client, eid)
                item = c and {"title": c.name, "link": f"/clients/{eid}"}
        elif etype == "consultant":
            c = db.get(Consultant, eid)
            item = c and {"title": c.name, "link": f"/consultants/{eid}", "sub": c.category}
        elif etype == "meeting":
            m = db.get(Meeting, eid)
            if m and (m.project_id is None or vis is None or m.project_id in vis):
                item = {"title": m.title, "link": f"/calendar?meeting={eid}"}
        elif etype == "message":
            if member_channels is None:
                member_channels = set(db.execute(select(ChatMember.channel_id).where(ChatMember.user_id == p.id)).scalars())
            m = db.get(ChatMessage, eid)
            if m and not m.deleted and m.channel_id in member_channels:
                item = {"title": "Message", "link": f"/messenger?channel={m.channel_id}&message={eid}"}
        if item:
            item.update({"type": etype, "id": eid, "snippet": snip})
            out.append(item)
            if len(out) >= limit:
                break
    return out
