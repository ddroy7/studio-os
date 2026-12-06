"""DEMO MODE seed data.

* Three publicly documented projects are recorded with their public source URL and
  ``data_origin='public_verified'``. Only facts present on the public pages are used.
* Everything else (people, clients, tasks, workflows) is fictional and named "Demo …".
* Every seeded row carries ``is_demo=True`` so it can be removed in one step.
* Demo account passwords are random per installation and stored only in
  <data>/configuration/demo-credentials.json (visible to the Super Administrator).
"""
from __future__ import annotations

import json
import secrets
import shutil
from datetime import date, datetime, time, timedelta

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from ..config import bundle_root, get_settings
from ..models import (RFI, Attendance, ChatChannel, ChatMember, ChatMessage, Client, Consultant, Department, Drawing,
                      DrawingRevision, Employee, FilePermission, FileRecord, FileTransfer, LeavePolicy, LeaveRequest,
                      Material, Meeting, MeetingAttendee, Project, ProjectAlias, ProjectConsultant, ProjectFolderMapping,
                      ProjectMember, ProjectMilestone, ProjectPhase, ProjectTemplate, Role, SiteIssue, SiteReport,
                      StorageRoot, SupplierQuotation, Task, TaskAssignee, TaskAttachment, TimeEntry, TransferAttachment,
                      TransferRecipient, User, utcnow)
from ..security.passwords import hash_password
from .common import office_today, set_setting

DEMO_PEOPLE = [
    # username, full name, designation, role, department
    ("demo.admin", "Demo Administrator", "Office Administrator", "admin", "Administration"),
    ("demo.pa", "Demo Project Architect", "Project Architect", "project_manager", "Architecture"),
    ("demo.junior", "Demo Junior Architect", "Junior Architect", "employee", "Architecture"),
    ("demo.interior", "Demo Interior Designer", "Interior Designer", "employee", "Interior"),
    ("demo.cad", "Demo CAD Technician", "CAD Technician", "employee", "Architecture"),
    ("demo.site", "Demo Site Architect", "Site Architect", "employee", "Site & Construction"),
    ("demo.intern", "Demo Architectural Intern", "Architectural Intern", "employee", "Architecture"),
]

PUBLIC_PROJECTS = [
    dict(code="DS-2023-D01", name="Kolpotoru", project_type="renovation", status="completed",
         location="Road 27, Dhanmondi, Dhaka", completion_date=date(2023, 12, 31), progress=100,
         description="Renovation with structural retrofitting. Public credit: design and construction by Dialogue Studio. "
                     "Construction duration: 10 months. Completed December 2023.",
         tags=["renovation", "structural retrofitting", "public record"], template_key="renovation",
         source="https://prantography.com/architecture-interior/kolpotoru/", folder_hint="2023_Kolpotoru"),
    dict(code="DS-2025-D02", name="The Cozy Bean", project_type="interior", status="completed",
         location="Dhanmondi, Dhaka", completion_date=date(2025, 5, 31), progress=100,
         description="Restaurant interior. Public credit: design and construction by Dialogue Studio. Completed May 2025.",
         tags=["restaurant", "interior", "public record"], template_key="interior",
         source="https://prantography.com/architecture-interior/the-cozy-bean/", folder_hint="2025_The_Cozy_Bean"),
    dict(code="DS-2026-D03", name="Dhaka Club Limited Architectural Design Competition", project_type="competition",
         status="archived", location="Dhaka", progress=0,
         description="Institutional architectural competition. Publicly documented as a competition entry shared in 2026. "
                     "The competition result, client contract and construction status are NOT known and are not assumed.",
         tags=["competition", "institutional", "public record"], template_key="competition",
         source="https://www.megabizdir.com/BD/Dhaka/107577959054034/Dialogue-Studio (could not be re-fetched on "
                "2026-12-06: HTTP 403; details as provided in the project brief)",
         folder_hint="2026_Dhaka_Club_Competition"),
]


def credentials_path():
    return get_settings().config_dir / "demo-credentials.json"


def read_credentials() -> list[dict]:
    p = credentials_path()
    if not p.exists():
        return []
    return json.loads(p.read_text("utf-8"))


def demo_counts(db: Session) -> dict:
    out = {}
    for model in (User, Employee, Project, Task, Client, Consultant, StorageRoot, Meeting, LeaveRequest, TimeEntry, FileTransfer):
        out[model.__tablename__] = db.execute(select(func.count()).select_from(model).where(model.is_demo.is_(True))).scalar()
    return out


def _pw() -> str:
    return "Demo-" + secrets.token_urlsafe(9)


def load_demo(db: Session, admin_user_id: int, run_scan: bool = True) -> dict:
    from ..api.chat import ensure_announcements, ensure_project_channel
    from . import search as sx

    today = office_today(db)
    roles = {r.key: r for r in db.execute(select(Role)).scalars()}
    deps = {}
    for name in ("Architecture", "Interior", "Site & Construction", "Administration"):
        d = db.execute(select(Department).where(Department.name == name)).scalar_one_or_none()
        if d is None:
            d = Department(name=name)
            db.add(d)
            db.flush()
        deps[name] = d
    creds, users = [], {}
    n = db.execute(select(func.count(Employee.id))).scalar()
    for i, (uname, full, desig, role, dep) in enumerate(DEMO_PEOPLE, start=1):
        pw = _pw()
        u = User(username=uname, password_hash=hash_password(pw), role_id=roles[role].id, is_demo=True)
        db.add(u)
        db.flush()
        db.add(Employee(employee_code=f"DEMO-{i:03d}", user_id=u.id, full_name=full, designation=desig,
                        department_id=deps[dep].id, joining_date=date(2024, 1, 15), work_email=f"{uname}@example.invalid",
                        employment_type="intern" if "Intern" in desig else "full_time", is_demo=True,
                        skills=["AutoCAD", "SketchUp"] if "CAD" in desig or "Architect" in desig else ["3ds Max", "Photoshop"]))
        users[uname] = u
        creds.append({"username": uname, "password": pw, "role": roles[role].name, "designation": desig})
    db.flush()
    pa, jr, it, cad, site, intern, dadmin = (users[k].id for k in ("demo.pa", "demo.junior", "demo.interior", "demo.cad",
                                                                  "demo.site", "demo.intern", "demo.admin"))
    c1 = Client(client_code="DEMO-CL-01", name="Demo Client — Residential Owner", kind="individual", status="active",
                contact_person="Demo Contact", email="client1@example.invalid", phone="+880 1XXX-XXXXXX (demo)",
                requirements="Four-storey family residence (fictional)", follow_up_date=today + timedelta(days=5), is_demo=True)
    c2 = Client(client_code="DEMO-CL-02", name="Demo Client — Office Tenant Ltd.", kind="organization", status="potential",
                contact_person="Demo Facilities Manager", email="client2@example.invalid", follow_up_date=today + timedelta(days=2),
                requirements="Office interior fit-out inquiry (fictional)", is_demo=True)
    db.add_all([c1, c2])
    cons = [Consultant(name="Demo Structural Consultants", category="structural_engineer", expertise="RCC design, retrofitting", is_demo=True),
            Consultant(name="Demo MEP Engineering", category="electrical_engineer", expertise="Electrical & plumbing design", is_demo=True),
            Consultant(name="Demo Builders & Contractors", category="contractor", expertise="General contractor", is_demo=True),
            Consultant(name="Demo Tiles Supplier", category="material_supplier", expertise="Floor and wall tiles", is_demo=True)]
    db.add_all(cons)
    db.flush()

    projects = {}
    for spec in PUBLIC_PROJECTS:
        s = dict(spec)
        hint = s.pop("folder_hint")
        pr = Project(**s, data_origin="public_verified", is_demo=True,
                     notes="Verified public information only (see Source). Workflow records attached to this project are fictional demo data.")
        db.add(pr)
        db.flush()
        db.add(ProjectAlias(project_id=pr.id, alias=hint))
        projects[pr.name] = pr
    res = Project(code="DS-2026-D04", name="DEMO Residential Project", client_id=c1.id, project_type="residential",
                  status="active", priority="high", location="Dhaka (fictional site)", manager_id=pa,
                  description="Fictional four-storey residence used to demonstrate live workflows.",
                  start_date=today - timedelta(days=60), target_date=today + timedelta(days=150), progress=35,
                  data_origin="fictional_demo", template_key="standard", tags=["demo"], is_demo=True,
                  site_area="3 katha (demo)", built_up_area="6,000 sft (demo)")
    office = Project(code="DS-2026-D05", name="DEMO Office Interior Fit-out", client_id=c2.id, project_type="interior",
                     status="proposal", location="Gulshan, Dhaka (fictional)", manager_id=pa,
                     description="Fictional office interior proposal.", start_date=today - timedelta(days=10),
                     target_date=today + timedelta(days=90), progress=5, data_origin="fictional_demo", template_key="interior",
                     tags=["demo"], is_demo=True)
    db.add_all([res, office])
    db.flush()
    projects[res.name], projects[office.name] = res, office
    for pr in projects.values():
        tpl = db.execute(select(ProjectTemplate).where(ProjectTemplate.key == pr.template_key)).scalar_one_or_none()
        if tpl:
            for i, ph in enumerate(tpl.phases):
                status = "completed" if pr.status == "completed" else "pending"
                if pr is res:
                    status = "completed" if i < 5 else "active" if i == 5 else "pending"
                db.add(ProjectPhase(project_id=pr.id, name=ph["name"], sort_order=i, status=status,
                                    requires_approval=bool(ph.get("requires_approval"))))
                if pr is res and i == 5:
                    res.current_phase = ph["name"]
    db.flush()
    team = [(pa, "manager", True), (jr, "architect", False), (cad, "member", False), (site, "site", False),
            (intern, "member", False), (dadmin, "viewer", False)]
    for uid, role, ca in team:
        db.add(ProjectMember(project_id=res.id, user_id=uid, project_role=role, can_approve=ca))
    for uid, role, ca in [(pa, "manager", True), (it, "designer", False), (cad, "member", False)]:
        db.add(ProjectMember(project_id=office.id, user_id=uid, project_role=role, can_approve=ca))
    db.add(ProjectMember(project_id=projects["The Cozy Bean"].id, user_id=it, project_role="designer"))
    db.add(ProjectConsultant(project_id=res.id, consultant_id=cons[0].id, role="Structural"))
    db.add(ProjectConsultant(project_id=res.id, consultant_id=cons[2].id, role="Contractor"))
    db.add_all([ProjectMilestone(project_id=res.id, title="Schematic design presentation", due_date=today + timedelta(days=6), kind="milestone"),
                ProjectMilestone(project_id=res.id, title="RAJUK submission (demo)", due_date=today + timedelta(days=45), kind="submission")])
    db.flush()

    def mk_task(title, assignees, status="todo", due=7, est=8, prio="normal", desc="", reviewer=pa, project=res):
        t = Task(project_id=project.id, title=title, description=desc, assigned_by=pa if project in (res, office) else admin_user_id,
                 reviewer_id=reviewer, status=status, deadline=today + timedelta(days=due) if due is not None else None,
                 estimated_hours=est, priority=prio, start_date=today - timedelta(days=3), is_demo=True,
                 progress={"todo": 0, "in_progress": 40, "submitted": 90, "revision_required": 70, "approved": 100}.get(status, 0))
        db.add(t)
        db.flush()
        for uid in assignees:
            db.add(TaskAssignee(task_id=t.id, user_id=uid, assigned_by=t.assigned_by))
        return t

    t1 = mk_task("Update ground floor plan A101 to R03", [jr], "in_progress", 0, 10, "high",
                 "Incorporate client comments on the kitchen and stair layout.")
    t2 = mk_task("Prepare front elevation A201 R02", [cad], "todo", 4, 6)
    t3 = mk_task("Site measurement verification", [site], "in_progress", -2, 5, "high")
    t4 = mk_task("Material sample board", [intern], "todo", 9, 4)
    t5 = mk_task("Section A-A coordination with structure", [jr, cad], "submitted", 2, 12)
    t6 = mk_task("Concept presentation boards", [it], "todo", 12, 16, project=office)
    t7 = mk_task("Weekly drawing register update", [cad], "todo", 3, 1)
    t7.recurrence = "weekly"
    db.flush()
    for t in (t1, t2, t3, t4, t5, t6, t7):
        sx.index_task(db, t)

    for pr in projects.values():
        sx.index_project(db, pr)
    for c in cons:
        sx.index_consultant(db, c)
    sx.index_client(db, c1)
    sx.index_client(db, c2)
    for e in db.execute(select(Employee).where(Employee.is_demo.is_(True))).scalars():
        sx.index_employee(db, e)

    # Meetings, site report, RFI, BOQ
    def at(days, hh):
        local = datetime.combine(today + timedelta(days=days), time(hh, 0))
        return local - timedelta(hours=6)  # Asia/Dhaka (UTC+6) -> UTC

    m1 = Meeting(project_id=res.id, title="Client review — schematic design", kind="client", starts_at=at(3, 11),
                 ends_at=at(3, 12), location="Studio meeting room", agenda="Review options; confirm stair position",
                 action_items=[{"text": "Revise stair core option B", "assignee_id": jr}], created_by=pa, is_demo=True)
    m2 = Meeting(project_id=res.id, title="Site visit — foundation check", kind="site_visit", starts_at=at(5, 10),
                 location="Project site (demo)", created_by=pa, is_demo=True)
    m3 = Meeting(project_id=None, title="Weekly studio review", kind="internal", starts_at=at(1, 16), created_by=dadmin,
                 agenda="Deadlines, workload, upcoming submissions", is_demo=True)
    db.add_all([m1, m2, m3])
    db.flush()
    for m, people in ((m1, [pa, jr]), (m2, [pa, site]), (m3, [pa, jr, it, cad, site, intern, dadmin])):
        for uid in people:
            db.add(MeetingAttendee(meeting_id=m.id, user_id=uid))
        sx.index_meeting(db, m)
    sr = SiteReport(project_id=res.id, visit_date=today - timedelta(days=4), visitor_id=site, contractor_id=cons[2].id,
                    work_progress="Pile cap excavation 60% complete (demo).", observations="Shoring at east boundary needs review.",
                    required_decisions="Confirm revised pile cap level.", is_demo=True)
    db.add(sr)
    db.flush()
    db.add(SiteIssue(site_report_id=sr.id, project_id=res.id, category="site_discrepancy",
                     description="Boundary wall offset differs from survey by ~150 mm (demo).", responsible_id=site,
                     follow_up_date=today + timedelta(days=3)))
    db.add(RFI(project_id=res.id, number="RFI-001", subject="Pile cap level clarification", raised_by="Demo Builders & Contractors",
               assigned_to=pa, due_date=today + timedelta(days=2), question="Confirm top of pile cap level (demo).", is_demo=True))
    mats = [("M-001", "Brick work 250 mm", "cum", 120, 9500, 9200), ("M-002", "Ceramic floor tile 600x600", "sqm", 480, 1450, 1380),
            ("M-003", "uPVC window", "nos", 24, 18500, None)]
    for code, desc, unit, qty, est, quote in mats:
        mm = Material(project_id=res.id, item_code=code, description=desc, unit=unit, quantity=qty, estimated_rate=est,
                      quoted_rate=quote, supplier_id=cons[3].id if code == "M-002" else None, is_demo=True)
        db.add(mm)
        db.flush()
        if code == "M-002":
            db.add_all([SupplierQuotation(material_id=mm.id, supplier_id=cons[3].id, supplier_name=cons[3].name, rate=1380),
                        SupplierQuotation(material_id=mm.id, supplier_name="Demo Alternative Supplier", rate=1425)])

    # Attendance, leave, timesheets
    pol = db.execute(select(LeavePolicy).order_by(LeavePolicy.id)).scalars().first()
    for uid in (pa, jr, cad):
        db.add(Attendance(user_id=uid, work_date=today, check_in=datetime.combine(today, time(3, 35)), mode="office", is_demo=True))
    db.add(Attendance(user_id=site, work_date=today, check_in=datetime.combine(today, time(3, 50)), mode="site", is_demo=True))
    if pol:
        db.add(LeaveRequest(user_id=intern, policy_id=pol.id, start_date=today + timedelta(days=8), end_date=today + timedelta(days=9),
                            days=2, reason="Family event (demo)", status="pending", is_demo=True))
    for d in range(1, 4):
        db.add(TimeEntry(user_id=jr, project_id=res.id, task_id=t1.id, work_date=today - timedelta(days=d), hours=3.5,
                         notes="A101 revisions (demo)", status="submitted", is_demo=True))
    db.add(TimeEntry(user_id=cad, project_id=res.id, task_id=t5.id, work_date=today - timedelta(days=1), hours=4, is_demo=True))

    # Storage
    src = bundle_root() / "demo-storage"
    dest = get_settings().data_dir / "demo-storage"
    if src.is_dir() and not dest.exists():
        shutil.copytree(src, dest)
    root = None
    if dest.is_dir():
        root = StorageRoot(name="Demo Studio Drive", path=str(dest / "Projects"), kind="local", is_demo=True,
                           scan_interval_minutes=15)
        db.add(root)
    db.flush()

    # Messenger
    ensure_announcements(db)
    for pr in (res, office):
        ensure_project_channel(db, pr)
    db.flush()
    ann = db.execute(select(ChatChannel).where(ChatChannel.kind == "announcement")).scalar_one()
    db.add(ChatMessage(channel_id=ann.id, user_id=dadmin, body="Welcome to Dialogue Studio OS (demo mode). All records here are demonstration data."))
    pch = db.execute(select(ChatChannel).where(ChatChannel.kind == "project", ChatChannel.project_id == res.id)).scalar_one()
    db.add(ChatMessage(channel_id=pch.id, user_id=pa, body="Team: please keep A101 revisions in 05_Working_Drawings and submit via the task."))
    db.add(ChatMessage(channel_id=pch.id, user_id=jr, body="Noted. R03 will be ready for review tomorrow."))

    set_setting(db, "demo_mode", True)
    db.commit()

    if root is not None and run_scan:
        from ..storage.scanner import scan_root

        scan_root(root.id, "full")
        _post_scan(db, root.id, projects, users, pa, jr, cad, admin_user_id, t1, t5)
        db.commit()

    credentials_path().write_text(json.dumps(creds, indent=2), "utf-8")
    try:
        import os

        os.chmod(credentials_path(), 0o600)
    except OSError:
        pass
    return {"accounts": [{k: v for k, v in c.items() if k != "password"} for c in creds],
            "credentials_file": str(credentials_path())}


def _post_scan(db: Session, root_id: int, projects, users, pa, jr, cad, admin_id, t1, t5) -> None:
    from ..storage.matcher import apply_mapping
    from . import search as sx

    res = projects["DEMO Residential Project"]
    for m in db.execute(select(ProjectFolderMapping).where(ProjectFolderMapping.storage_root_id == root_id)).scalars():
        if m.rel_path in ("DEMO_Residential_Project", "2025_The_Cozy_Bean") and m.suggested_project_id:
            apply_mapping(db, m, m.suggested_project_id, admin_id, "approved", "Demo seed")
    db.flush()

    def f(rel):
        return db.execute(select(FileRecord).where(FileRecord.storage_root_id == root_id, FileRecord.rel_path == rel)).scalar_one_or_none()

    base = "DEMO_Residential_Project"
    # team may view concept + working drawings; employees are denied the administration folder
    for folder in ("03_Concept", "05_Working_Drawings", "01_Client_Brief"):
        db.add(FilePermission(storage_root_id=root_id, rel_path=f"{base}/{folder}", is_folder=True, principal_type="project_team",
                              principal_id=res.id, actions=["view", "preview", "download"], granted_by=admin_id, note="Demo seed"))
    db.add(FilePermission(storage_root_id=root_id, rel_path=f"{base}/00_Administration", is_folder=True, principal_type="role",
                          principal_value="employee", actions=["view"], effect="deny", granted_by=admin_id,
                          note="Administration folder restricted"))
    a101 = f(f"{base}/05_Working_Drawings/DS26D04-AR-A101-R02.pdf")
    a301 = f(f"{base}/05_Working_Drawings/DS26D04-AR-A301-R01.pdf")
    dxf = f(f"{base}/04_Design_Development/DS26D04-AR-A101-Ground_Floor_Plan.dxf")
    if a101:
        db.add(TaskAttachment(task_id=t1.id, file_id=a101.id, added_by=pa))
    if dxf:
        db.add(TaskAttachment(task_id=t1.id, file_id=dxf.id, added_by=pa))
    if a301:
        db.add(TaskAttachment(task_id=t5.id, file_id=a301.id, added_by=pa))
    for num, title, ff, rev, status in (("A101", "Ground floor plan", a101, "R02", "under_review"),
                                        ("A201", "Front elevation", f(f"{base}/05_Working_Drawings/DS26D04-AR-A201-R01.pdf"), "R01", "wip"),
                                        ("A301", "Section A-A", a301, "R01", "shared")):
        d = Drawing(project_id=res.id, drawing_number=f"DS26D04-AR-{num}", title=title, discipline="architectural",
                    phase="Schematic design", current_revision=rev, prepared_by=jr if num != "A201" else cad,
                    file_id=ff.id if ff else None, status=status)
        db.add(d)
        db.flush()
        db.add(DrawingRevision(drawing_id=d.id, revision=rev, status=status, file_id=d.file_id, user_id=pa, note="Demo seed"))
        sx.index_drawing(db, d)
    if a101:
        tr = FileTransfer(sender_id=pa, project_id=res.id, subject="A101 R02 for coordination", purpose="for_coordination",
                          message="Please check the stair core against the structural grid.", status="sent", sent_at=utcnow(),
                          is_demo=True)
        db.add(tr)
        db.flush()
        db.add(TransferRecipient(transfer_id=tr.id, user_id=cad, kind="to"))
        db.add(TransferAttachment(transfer_id=tr.id, file_id=a101.id, name=a101.name, size=a101.size,
                                  modified_fs=a101.modified_fs, revision=a101.detected_revision, sha256=a101.content_hash))


def remove_demo_data(db: Session, keep_user_id: int) -> dict:
    """Delete every is_demo row (and dependent rows via FK cascades). Real records are untouched."""
    counts = demo_counts(db)
    demo_users = [u for u in db.execute(select(User.id).where(User.is_demo.is_(True))).scalars() if u != keep_user_id]
    demo_projects = list(db.execute(select(Project.id).where(Project.is_demo.is_(True))).scalars())
    # Channels for demo projects cascade with project; announcement messages by demo users are deleted.
    if demo_users:
        db.query(ChatMessage).filter(ChatMessage.user_id.in_(demo_users)).delete(synchronize_session=False)
    for model in (FileTransfer, TimeEntry, LeaveRequest, Attendance, Meeting, Task, SiteReport, RFI, Material):
        db.query(model).filter(model.is_demo.is_(True)).delete(synchronize_session=False)
    if demo_projects:
        db.query(Project).filter(Project.id.in_(demo_projects)).delete(synchronize_session=False)
    db.query(StorageRoot).filter(StorageRoot.is_demo.is_(True)).delete(synchronize_session=False)
    db.query(Client).filter(Client.is_demo.is_(True)).delete(synchronize_session=False)
    db.query(Consultant).filter(Consultant.is_demo.is_(True)).delete(synchronize_session=False)
    db.query(Employee).filter(Employee.is_demo.is_(True)).delete(synchronize_session=False)
    if demo_users:
        db.query(User).filter(User.id.in_(demo_users)).delete(synchronize_session=False)
    set_setting(db, "demo_mode", False)
    db.flush()
    from . import search as sx

    sx.rebuild(db)
    p = credentials_path()
    if p.exists():
        p.unlink()
    demo_dir = get_settings().data_dir / "demo-storage"
    if demo_dir.is_dir():
        shutil.rmtree(demo_dir, ignore_errors=True)  # application-generated copy only, never a registered real folder
    return counts
