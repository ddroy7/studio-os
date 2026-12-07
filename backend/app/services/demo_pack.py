"""Demo packs: office-specific demonstration data supplied OUTSIDE this repository.

A demo pack is a folder with ``pack.json`` plus optional ``covers/`` (project photos) and ``storage/`` (sample files).
When a pack is present, demo mode loads it instead of the built-in fictional demo. Nothing in a pack is code: it is
plain data, validated here, and every row it creates is ``is_demo=True`` so "Remove demo data" deletes it.

Where a pack is looked for (first match wins):
  1. ``STUDIOOS_DEMO_PACK`` environment variable
  2. ``<data folder>/demo-pack``   (the Windows installer copies a ``demo-pack`` folder found next to Setup.exe here)
  3. ``<edition folder>/demo-pack`` (bundled by a build-time edition)

References inside pack.json: people by ``username`` ("@admin" = the account that loads the pack), projects by
``code``, consultants and tasks by ``key``. Day values are offsets from the office's "today"; hours are office local
time. See docs/BRANDING.md, "Demo packs", for the format.
"""
from __future__ import annotations

import json
import os
import secrets
import shutil
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import edition_dir, get_settings
from ..models import (RFI, Attendance, AuditLog, ChatChannel, ChatMessage, Client, Consultant, Department, Drawing,
                      DrawingRevision, Employee, FilePermission, FileRecord, FileTransfer, LeavePolicy, LeaveRequest,
                      Material, Meeting, MeetingAttendee, Notification, Project, ProjectAlias, ProjectConsultant,
                      ProjectFolderMapping, ProjectMember, ProjectMilestone, ProjectPhase, ProjectTemplate, Role,
                      SiteIssue, SiteReport, StorageRoot, SupplierQuotation, Task, TaskAssignee, TaskAttachment,
                      TimeEntry, TransferAttachment, TransferRecipient, User, utcnow)
from ..security.passwords import hash_password
from .common import office_today, office_tz, set_setting

PACK_FILE = "pack.json"
TASK_PROGRESS = {"todo": 0, "in_progress": 45, "submitted": 90, "revision_required": 70, "approved": 100}


class PackError(ValueError):
    pass


def pack_dir() -> Path | None:
    env = os.environ.get("STUDIOOS_DEMO_PACK")
    cands = [Path(env).expanduser()] if env else [get_settings().data_dir / "demo-pack", edition_dir() / "demo-pack"]
    for c in cands:
        if (c / PACK_FILE).is_file():
            return c
    return None


def read_pack(d: Path | None = None) -> dict | None:
    d = d or pack_dir()
    if d is None:
        return None
    try:
        data = json.loads((d / PACK_FILE).read_text("utf-8"))
    except (OSError, ValueError) as exc:
        raise PackError(f"Demo pack could not be read: {exc}") from exc
    if not isinstance(data, dict) or data.get("format") != 1:
        raise PackError("Demo pack: unsupported format (expected \"format\": 1)")
    return data


def pack_info() -> dict | None:
    """Short description for the setup wizard and settings; None when no (valid) pack is present."""
    try:
        p = read_pack()
    except PackError:
        return None
    if not p:
        return None
    return {"name": str(p.get("name", "Demo pack"))[:120], "description": str(p.get("description", ""))[:400],
            "banner": str(p.get("banner", ""))[:300], "projects": len(p.get("projects", [])),
            "people": len(p.get("people", []))}


def _safe_child(base: Path, rel: str) -> Path:
    p = (base / rel).resolve()
    if base.resolve() not in p.parents and p != base.resolve():
        raise PackError(f"Demo pack: path outside the pack: {rel}")
    return p


def load_pack(db: Session, admin_user_id: int, run_scan: bool = True) -> dict:
    from ..api.chat import ensure_announcements, ensure_project_channel
    from . import search as sx
    from .demo import credentials_path

    base = pack_dir()
    pk = read_pack(base)
    if pk is None:
        raise PackError("No demo pack found")
    today = office_today(db)
    tz = office_tz(db)
    sample = pk.get("sample_note", "Sample demonstration data")

    def d(n):  # day offset -> date
        return None if n is None else today + timedelta(days=int(n))

    def utc_at(day, hh, mm=0):
        local = datetime.combine(d(day), time(int(hh), int(mm)), tzinfo=tz)
        return local.astimezone(timezone.utc).replace(tzinfo=None)

    roles = {r.key: r for r in db.execute(select(Role)).scalars()}
    deps: dict[str, Department] = {}

    def dep(name):
        if name not in deps:
            x = db.execute(select(Department).where(Department.name == name)).scalar_one_or_none()
            if x is None:
                x = Department(name=name)
                db.add(x)
                db.flush()
            deps[name] = x
        return deps[name]

    for name in pk.get("departments", []):
        dep(name)

    # People ---------------------------------------------------------------------------------------------------
    creds, U = [], {"@admin": admin_user_id}
    for i, p in enumerate(pk.get("people", []), start=1):
        role = roles.get(p.get("role", "employee"))
        if role is None or role.key == "super_admin":
            raise PackError(f"Demo pack: unknown or not allowed role for {p.get('username')}")
        if db.execute(select(User).where(User.username == p["username"])).scalar_one_or_none():
            raise PackError(f"Demo pack: username already exists: {p['username']}")
        pw = "Demo-" + secrets.token_urlsafe(9)
        u = User(username=p["username"], password_hash=hash_password(pw), role_id=role.id, is_demo=True)
        db.add(u)
        db.flush()
        db.add(Employee(employee_code=p.get("code") or f"DEMO-{i:03d}", user_id=u.id, full_name=p["full_name"],
                        designation=p.get("designation", ""), department_id=dep(p["department"]).id if p.get("department") else None,
                        joining_date=date(2024, 1, 15), work_email=f"{p['username']}@example.invalid",
                        weekly_capacity_hours=float(p.get("capacity", 40)), skills=p.get("skills", []), is_demo=True))
        U[p["username"]] = u.id
        creds.append({"username": p["username"], "password": pw, "role": role.name, "designation": p.get("designation", "")})
    db.flush()
    me = db.get(User, admin_user_id)
    ae = pk.get("admin_employee")
    if ae and me is not None:
        if me.employee is None:
            db.add(Employee(employee_code="DEMO-000", user_id=me.id, full_name=ae.get("full_name", "Administrator"),
                            designation=ae.get("designation", ""), is_demo=True, work_email="",
                            department_id=dep(ae["department"]).id if ae.get("department") else None))
        else:
            if ae.get("department"):
                me.employee.department_id = dep(ae["department"]).id
            if ae.get("designation"):
                me.employee.designation = ae["designation"]

    def uid(k):
        if k not in U:
            raise PackError(f"Demo pack: unknown person {k}")
        return U[k]

    # Clients and consultants ---------------------------------------------------------------------------------
    clients = {}
    for i, c in enumerate(pk.get("clients", []), start=1):
        x = Client(client_code=c.get("code") or f"DEMO-CL-{i:02d}", name=c["name"], kind=c.get("kind", "organization"),
                   status=c.get("status", "active"), contact_person=c.get("contact", "Sample contact"),
                   email=f"client{i}@example.invalid", requirements=c.get("requirements", sample),
                   follow_up_date=d(c.get("follow_up_day")), is_demo=True)
        db.add(x)
        clients[x.client_code] = x
    cons = {}
    for c in pk.get("consultants", []):
        x = Consultant(name=c["name"], category=c.get("category", "other"), expertise=c.get("expertise", ""), is_demo=True)
        db.add(x)
        cons[c["key"]] = x
    db.flush()

    # Projects -----------------------------------------------------------------------------------------------
    covers_dst = get_settings().data_dir / "project-covers"
    P: dict[str, Project] = {}
    for n, s in enumerate(pk.get("projects", [])):
        cover = ""
        if s.get("cover") and base is not None:
            src = _safe_child(base, s["cover"])
            if src.is_file():
                covers_dst.mkdir(parents=True, exist_ok=True)
                cover = f"{s['code']}{src.suffix.lower()}"
                shutil.copy2(src, covers_dst / cover)
        pr = Project(code=s["code"], name=s["name"], project_type=s.get("type", "other"), status=s.get("status", "active"),
                     priority=s.get("priority", "normal"), location=s.get("location", ""), template_key=s.get("template", "standard"),
                     manager_id=uid(s["manager"]) if s.get("manager") else None, progress=int(s.get("progress", 0)),
                     cover_image=cover, start_date=d(s.get("start_day")), target_date=d(s.get("target_day")),
                     client_id=clients[s["client"]].id if s.get("client") in clients else None,
                     description=s.get("description", ""), tags=s.get("tags", []), source=s.get("source", ""),
                     data_origin=s.get("data_origin", "fictional_demo"), notes=s.get("notes", sample), is_demo=True)
        db.add(pr)
        db.flush()
        if s.get("folder"):
            db.add(ProjectAlias(project_id=pr.id, alias=s["folder"]))
        P[pr.code] = pr
        tpl = db.execute(select(ProjectTemplate).where(ProjectTemplate.key == pr.template_key)).scalar_one_or_none()
        if tpl and s.get("phase_index") is not None:
            pi = int(s["phase_index"])
            for i, ph in enumerate(tpl.phases):
                db.add(ProjectPhase(project_id=pr.id, name=ph["name"], sort_order=i,
                                    status="completed" if i < pi else "active" if i == pi else "pending",
                                    requires_approval=bool(ph.get("requires_approval"))))
                if i == pi:
                    pr.current_phase = ph["name"]
        for m in s.get("team", []):
            db.add(ProjectMember(project_id=pr.id, user_id=uid(m["user"]), project_role=m.get("role", "member"),
                                 can_approve=bool(m.get("can_approve"))))
        for k in pk.get("all_project_viewers", []):
            if not any(m["user"] == k for m in s.get("team", [])):
                db.add(ProjectMember(project_id=pr.id, user_id=uid(k), project_role="viewer"))
        for c in s.get("consultants", []):
            db.add(ProjectConsultant(project_id=pr.id, consultant_id=cons[c["key"]].id, role=c.get("role", "")))
        for m in s.get("milestones", []):
            db.add(ProjectMilestone(project_id=pr.id, title=m["title"], due_date=d(m.get("day")), kind=m.get("kind", "milestone")))
    db.flush()

    def pid(code):
        if code not in P:
            raise PackError(f"Demo pack: unknown project {code}")
        return P[code].id

    # Tasks ----------------------------------------------------------------------------------------------------
    T: dict[str, Task] = {}
    tasks = []
    for t in pk.get("tasks", []):
        rev = t.get("reviewer")
        st = t.get("status", "todo")
        x = Task(project_id=pid(t["project"]), title=t["title"], description=t.get("description", sample),
                 assigned_by=uid(rev) if rev else admin_user_id, reviewer_id=uid(rev) if rev else None, status=st,
                 deadline=d(t.get("due_day")), estimated_hours=float(t.get("hours", 8)), priority=t.get("priority", "normal"),
                 start_date=d(t.get("start_day", -6)), progress=int(t.get("progress", TASK_PROGRESS.get(st, 0))), is_demo=True)
        db.add(x)
        db.flush()
        for w in t.get("assignees", []):
            db.add(TaskAssignee(task_id=x.id, user_id=uid(w), assigned_by=x.assigned_by))
        tasks.append(x)
        if t.get("key"):
            T[t["key"]] = x
    db.flush()
    for x in tasks:
        sx.index_task(db, x)
    for pr in P.values():
        sx.index_project(db, pr)
    for c in cons.values():
        sx.index_consultant(db, c)
    for c in clients.values():
        sx.index_client(db, c)
    for e in db.execute(select(Employee).where(Employee.is_demo.is_(True))).scalars():
        sx.index_employee(db, e)

    # Meetings, site, RFIs, materials ---------------------------------------------------------------------------
    for m in pk.get("meetings", []):
        mt = Meeting(project_id=pid(m["project"]) if m.get("project") else None, title=m["title"], kind=m.get("kind", "internal"),
                     starts_at=utc_at(m.get("day", 1), m.get("hour", 11)),
                     ends_at=utc_at(m.get("day", 1), m["end_hour"]) if m.get("end_hour") else None,
                     location=m.get("location", ""), agenda=m.get("agenda", ""), created_by=uid(m["by"]), is_demo=True)
        db.add(mt)
        db.flush()
        db.add(MeetingAttendee(meeting_id=mt.id, user_id=mt.created_by))
        sx.index_meeting(db, mt)
    for r in pk.get("site_reports", []):
        sr = SiteReport(project_id=pid(r["project"]), visit_date=d(r.get("day", -1)), visitor_id=uid(r["by"]),
                        contractor_id=cons[r["contractor"]].id if r.get("contractor") in cons else None,
                        work_progress=r.get("progress", ""), observations=r.get("observations", ""),
                        required_decisions=r.get("decisions", ""), is_demo=True)
        db.add(sr)
        db.flush()
        if r.get("issue", True):
            db.add(SiteIssue(site_report_id=sr.id, project_id=sr.project_id, category=r.get("category", "site_discrepancy"),
                             description=r.get("observations", ""), responsible_id=sr.visitor_id, follow_up_date=d(r.get("follow_up_day", 2))))
    for r in pk.get("rfis", []):
        db.add(RFI(project_id=pid(r["project"]), number=r["number"], subject=r["subject"], raised_by=r.get("raised_by", ""),
                   assigned_to=uid(r["assigned_to"]) if r.get("assigned_to") else None, due_date=d(r.get("due_day")),
                   question=r.get("question", ""), is_demo=True))
    for m in pk.get("materials", []):
        sup = cons.get(m.get("supplier", ""))
        quote = m.get("quoted_rate")
        mm = Material(project_id=pid(m["project"]), item_code=m["item_code"], description=m["description"], unit=m.get("unit", "nos"),
                      quantity=m.get("quantity", 0), estimated_rate=m.get("estimated_rate"), quoted_rate=quote,
                      approval_status="approved" if quote else "pending", delivery_status=m.get("delivery", "not_ordered"),
                      supplier_id=sup.id if (sup and quote) else None, specification=sample, is_demo=True)
        db.add(mm)
        db.flush()
        if quote and sup:
            db.add_all([SupplierQuotation(material_id=mm.id, supplier_id=sup.id, supplier_name=sup.name, rate=quote),
                        SupplierQuotation(material_id=mm.id, supplier_name=m.get("alt_supplier", "Sample Alternative Supplier"),
                                          rate=round(quote * 1.04, 0))])

    # Attendance, leave, time ----------------------------------------------------------------------------------
    for a in pk.get("attendance_today", []):
        hh, mm_ = (a.get("check_in", "09:00").split(":") + ["0"])[:2]
        db.add(Attendance(user_id=uid(a["user"]), work_date=today, check_in=utc_at(0, hh, mm_), mode=a.get("mode", "office"), is_demo=True))
    pol = db.execute(select(LeavePolicy).order_by(LeavePolicy.id)).scalars().first()
    if pol:
        for lv in pk.get("leave", []):
            days = int(lv.get("days", 1))
            db.add(LeaveRequest(user_id=uid(lv["user"]), policy_id=pol.id, start_date=d(lv.get("start_day", 0)),
                                end_date=d(lv.get("start_day", 0) + days - 1), days=days, reason=lv.get("reason", sample),
                                status=lv.get("status", "pending"),
                                decided_by=uid(lv["decided_by"]) if lv.get("decided_by") else None, is_demo=True))
    for te in pk.get("time_entries", []):
        db.add(TimeEntry(user_id=uid(te["user"]), project_id=pid(te["project"]), task_id=T[te["task"]].id if te.get("task") in T else None,
                         work_date=d(te.get("day", -1)), hours=float(te.get("hours", 1)), notes=te.get("notes", sample), is_demo=True))

    # Sample storage ---------------------------------------------------------------------------------------------
    stg = pk.get("storage") or {}
    root = None
    if stg and base is not None and (base / stg.get("folder", "storage")).is_dir():
        src = _safe_child(base, stg.get("folder", "storage"))
        dest = get_settings().data_dir / "demo-storage"
        if not dest.exists():
            shutil.copytree(src, dest)
        root = StorageRoot(name=stg.get("name", "Sample office drive"), path=str(dest), kind="local", is_demo=True,
                           scan_interval_minutes=15)
        db.add(root)
    db.flush()

    # Messenger, notifications, activity -------------------------------------------------------------------------
    ensure_announcements(db)
    for code in pk.get("project_channels", []):
        ensure_project_channel(db, P[code])
    db.flush()
    if pk.get("announcement"):
        ann = db.execute(select(ChatChannel).where(ChatChannel.kind == "announcement")).scalar_one()
        db.add(ChatMessage(channel_id=ann.id, user_id=uid(pk["announcement"]["by"]), body=pk["announcement"]["body"]))
    for m in pk.get("messages", []):
        ch = db.execute(select(ChatChannel).where(ChatChannel.kind == "project", ChatChannel.project_id == pid(m["project"]))).scalar_one_or_none()
        if ch:
            db.add(ChatMessage(channel_id=ch.id, user_id=uid(m["by"]), body=m["body"]))
    for nt in pk.get("notifications", []):
        link = nt.get("link", "")
        for code, pr in P.items():
            link = link.replace("{project:" + code + "}", str(pr.id))
        db.add(Notification(user_id=uid(nt.get("user", "@admin")), kind="demo", title=nt["title"], body=sample, link=link))
    for a in pk.get("activity", []):
        pr = P.get(a.get("project", ""))
        db.add(AuditLog(user_id=uid(a["by"]), action=a.get("action", "demo"), entity_type="project" if pr else "system",
                        entity_id=pr.id if pr else None, project_id=pr.id if pr else None,
                        summary=a["summary"] + (f" ({pr.name})" if pr else "")))

    set_setting(db, "demo_mode", True)
    set_setting(db, "demo_banner", str(pk.get("banner", ""))[:300])
    db.commit()

    if root is not None and run_scan:
        from ..storage.scanner import scan_root

        scan_root(root.id, "full")
        _post_scan(db, root.id, stg, P, U, T, admin_user_id, sample)
        db.commit()

    credentials_path().write_text(json.dumps(creds, indent=2), "utf-8")
    try:
        os.chmod(credentials_path(), 0o600)
    except OSError:
        pass
    return {"pack": pk.get("name", ""), "accounts": [{k: v for k, v in c.items() if k != "password"} for c in creds],
            "credentials_file": str(credentials_path())}


def _post_scan(db: Session, root_id: int, stg: dict, P, U, T, admin_id: int, sample: str) -> None:
    from ..storage.matcher import apply_mapping
    from . import search as sx

    approve = set(stg.get("approve_folders", []))
    for m in db.execute(select(ProjectFolderMapping).where(ProjectFolderMapping.storage_root_id == root_id)).scalars():
        if m.rel_path in approve and m.suggested_project_id:
            apply_mapping(db, m, m.suggested_project_id, admin_id, "approved", "Demo pack")
    db.flush()

    def f(rel):
        return db.execute(select(FileRecord).where(FileRecord.storage_root_id == root_id, FileRecord.rel_path == rel)).scalar_one_or_none()

    for g in stg.get("permissions", []):
        kw = dict(storage_root_id=root_id, rel_path=g["path"], is_folder=True, actions=g.get("actions", ["view"]),
                  effect=g.get("effect", "allow"), granted_by=admin_id, note=g.get("note", "Demo pack"))
        if g.get("project"):
            kw.update(principal_type="project_team", principal_id=P[g["project"]].id)
        else:
            kw.update(principal_type="role", principal_value=g.get("role", "employee"))
        db.add(FilePermission(**kw))
    for a in stg.get("task_attachments", []):
        ff = f(a["file"])
        if ff and a.get("task") in T:
            db.add(TaskAttachment(task_id=T[a["task"]].id, file_id=ff.id, added_by=U.get(a.get("by", "@admin"), admin_id)))
    for dw in stg.get("drawings", []):
        files = {r: f(p) for r, p in dw.get("revisions", {}).items()}
        cur = dw["current"]
        d = Drawing(project_id=P[dw["project"]].id, drawing_number=dw["number"], title=dw["title"],
                    discipline=dw.get("discipline", "architectural"), phase=dw.get("phase", ""), current_revision=cur,
                    prepared_by=U[dw["by"]], file_id=files[cur].id if files.get(cur) else None, status=dw.get("status", "under_review"))
        db.add(d)
        db.flush()
        for r, rf in files.items():
            db.add(DrawingRevision(drawing_id=d.id, revision=r, status=d.status if r == cur else "superseded",
                                   file_id=rf.id if rf else None, user_id=U[dw["by"]], note=sample))
        sx.index_drawing(db, d)
    for tr in stg.get("transfers", []):
        ff = f(tr["file"])
        if not ff:
            continue
        x = FileTransfer(sender_id=U[tr["from"]], project_id=P[tr["project"]].id, subject=tr["subject"],
                         purpose=tr.get("purpose", "for_coordination"), message=sample, status="sent", sent_at=utcnow(), is_demo=True)
        db.add(x)
        db.flush()
        db.add(TransferRecipient(transfer_id=x.id, user_id=U[tr["to"]], kind="to", acknowledged_at=utcnow() if tr.get("acknowledged") else None))
        db.add(TransferAttachment(transfer_id=x.id, file_id=ff.id, name=ff.name, size=ff.size, modified_fs=ff.modified_fs,
                                  revision=ff.detected_revision, sha256=ff.content_hash))
