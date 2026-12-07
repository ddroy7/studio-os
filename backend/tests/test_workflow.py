"""Mandatory functional scenarios 1-22 and 30, executed in order against one isolated install.

Each test is one numbered scenario from the specification; later steps build on earlier ones
(module-scoped environment), exactly as an office would use the system.
"""
from __future__ import annotations

import hashlib
import io
import os
from pathlib import Path

import pytest

from conftest import Api, create_employee

S: dict = {}  # shared state across the ordered scenario


def tree_digest(root: Path) -> dict[str, tuple[int, int, str]]:
    out = {}
    for dirpath, _dirs, files in os.walk(root):
        for n in files:
            p = Path(dirpath) / n
            st = p.stat()
            out[str(p.relative_to(root))] = (st.st_size, st.st_mtime_ns, hashlib.sha256(p.read_bytes()).hexdigest())
    return out


def test_00_snapshot_source_tree(menv):
    S["before"] = tree_digest(menv.storage)
    assert len(S["before"]) > 10


def test_01_admin_creates_employee(menv):
    a = menv.admin
    emp, pw = create_employee(a, "Test Employee One", "test.emp1", designation="Junior Architect")
    S["emp1"] = {"id": emp["user_id"], "employee_id": emp["id"], "pw": pw}
    emp2, pw2 = create_employee(a, "Test Employee Two", "test.emp2", designation="CAD Technician")
    S["emp2"] = {"id": emp2["user_id"], "pw": pw2}
    pa, pw3 = create_employee(a, "Test Project Architect", "test.pa", role="project_manager", designation="Project Architect")
    S["pa"] = {"id": pa["user_id"], "pw": pw3}
    outsider, pw4 = create_employee(a, "Test Outsider", "test.out")
    S["out"] = {"id": outsider["user_id"], "pw": pw4}
    names = [e["full_name"] for e in a.ok("get", "/employees")]
    assert "Test Employee One" in names
    # private HR fields are not visible to a normal employee
    e1 = Api(menv.app, "test.emp1", pw)
    r = e1.get(f"/employees/{S['emp1']['employee_id']}")
    assert r.status_code in (200, 403)
    if r.status_code == 200:
        assert "hr_notes" not in r.json() or r.json().get("hr_notes") in (None, "")


def test_02_admin_creates_project(menv):
    a = menv.admin
    code = a.ok("get", "/projects/next-code")
    pr = a.ok("post", "/projects", {"name": "DEMO Residential Project", "project_type": "residential", "template_key": "standard",
                                    "manager_id": S["pa"]["id"], "status": "active", "code": "T-2026-001"})
    S["project"] = pr["id"]
    other = a.ok("post", "/projects", {"name": "Secret Competition Entry", "project_type": "competition", "status": "active",
                                       "code": "T-2026-002"})
    S["other_project"] = other["id"]
    assert code
    detail = a.ok("get", f"/projects/{pr['id']}")
    assert detail["name"] == "DEMO Residential Project"


def test_03_admin_assigns_employees(menv):
    a = menv.admin
    for uid, role in ((S["emp1"]["id"], "designer"), (S["emp2"]["id"], "member"), (S["pa"]["id"], "architect")):
        a.ok("post", f"/projects/{S['project']}/members", {"user_id": uid, "project_role": role, "can_approve": uid == S["pa"]["id"]})
    detail = a.ok("get", f"/projects/{S['project']}")
    member_ids = {m["user_id"] for m in detail["members"]}
    assert {S["emp1"]["id"], S["emp2"]["id"], S["pa"]["id"]} <= member_ids


def test_04_admin_registers_storage(menv):
    a = menv.admin
    root = a.ok("post", "/storage/roots", {"name": "Test Office Drive", "path": str(menv.storage)})
    S["root"] = root["id"]
    res = a.ok("post", f"/storage/roots/{root['id']}/scan?wait=true")
    assert res.get("added", 0) > 10 or res.get("files", 0) > 10, res
    # relative paths and unreachable folders are rejected
    assert a.post("/storage/roots", {"path": "relative/folder"}).status_code == 422
    assert a.post("/storage/roots", {"path": str(menv.tmp / "does-not-exist")}).status_code == 422
    # employees cannot register storage
    e1 = Api(menv.app, "test.emp1", S["emp1"]["pw"])
    assert e1.post("/storage/roots", {"path": str(menv.tmp)}).status_code == 403


def test_05_detects_folders_and_suggests_mappings(menv):
    maps = menv.admin.ok("get", f"/storage/mappings?root_id={S['root']}")
    m = next(x for x in maps if x["rel_path"].endswith("DEMO_Residential_Project"))
    assert m["suggested_project_id"] == S["project"]
    assert m["confidence"] >= 0.8 and m["reason"]
    assert m["status"] in ("suggested", "pending")
    S["mapping"] = m["id"]


def test_06_admin_confirms_mapping(menv):
    a = menv.admin
    a.ok("post", f"/storage/mappings/{S['mapping']}/approve", {"project_id": S["project"]})
    maps = a.ok("get", f"/storage/mappings?root_id={S['root']}")
    m = next(x for x in maps if x["id"] == S["mapping"])
    assert m["status"] == "approved" and m["project_id"] == S["project"]
    files = a.ok("get", f"/files?project_id={S['project']}")
    assert any("A101" in f["name"] for f in files)
    hist = a.ok("get", f"/storage/mappings/{S['mapping']}/history")
    assert hist


def _file(menv, name_part: str) -> dict:
    files = menv.admin.ok("get", f"/files?q={name_part}")
    return next(f for f in files if name_part in f["name"])


def test_07_assign_task_and_authorize_files(menv):
    a = menv.admin
    f = _file(menv, "PRJ26D04-AR-A101-R02")
    S["file"] = f["id"]
    S["secret_file"] = _file(menv, "Fee_Notes_CONFIDENTIAL")["id"]
    t = a.ok("post", "/tasks", {"project_id": S["project"], "title": "Update ground floor plan", "assignee_ids": [S["emp1"]["id"]],
                                "reviewer_id": S["pa"]["id"], "file_ids": [S["file"]], "priority": "high",
                                "deadline": "2030-01-15"})
    S["task"] = t["id"]
    detail = a.ok("get", f"/tasks/{t['id']}")
    assert [x["file_id"] for x in detail["attachments"]] == [S["file"]]


def test_08_employee_sees_only_authorized(menv):
    e1 = Api(menv.app, "test.emp1", S["emp1"]["pw"])
    S["e1"] = e1
    projects = e1.ok("get", "/projects")
    ids = {p["id"] for p in (projects["items"] if isinstance(projects, dict) else projects)}
    assert S["project"] in ids and S["other_project"] not in ids
    assert e1.get(f"/projects/{S['other_project']}").status_code in (403, 404)
    files = e1.ok("get", "/files")
    names = {f["name"] for f in files}
    assert "PRJ26D04-AR-A101-R02.pdf" in names
    assert "Fee_Notes_CONFIDENTIAL.txt" not in names
    # the outsider (not on the project) sees neither
    out = Api(menv.app, "test.out", S["out"]["pw"])
    assert not [f for f in out.ok("get", "/files") if f["id"] == S["file"]]
    assert out.get(f"/files/{S['file']}").status_code == 404


def test_09_employee_downloads_authorized_file(menv):
    r = S["e1"].get(f"/files/{S['file']}/download")
    assert r.status_code == 200 and r.content.startswith(b"%PDF")
    hist = menv.admin.ok("get", f"/files/{S['file']}")["access_history"]
    assert any(h["action"] == "download" and "Test Employee One" in h["user"] for h in hist)


def test_10_unauthorized_file_denied(menv):
    e1 = S["e1"]
    assert e1.get(f"/files/{S['secret_file']}").status_code == 404
    assert e1.get(f"/files/{S['secret_file']}/download").status_code == 404
    assert e1.get(f"/files/{S['secret_file']}/preview").status_code == 404
    out = Api(menv.app, "test.out", S["out"]["pw"])
    assert out.get(f"/files/{S['file']}/download").status_code == 404


def test_11_employee_submits_for_review(menv):
    e1 = S["e1"]
    e1.ok("post", f"/tasks/{S['task']}/start", {})
    r = e1.ok("post", f"/tasks/{S['task']}/submit", {"comments": "First pass", "file_id": S["file"]})
    S["v1"] = r["file_version_id"]
    assert S["v1"]
    assert menv.admin.ok("get", f"/tasks/{S['task']}")["status"] == "submitted"
    # an assignee cannot approve own work
    assert e1.post(f"/tasks/{S['task']}/approve", {}).status_code == 403


def test_12_architect_requests_revision(menv):
    pa = Api(menv.app, "test.pa", S["pa"]["pw"])
    S["pa_c"] = pa
    assert pa.post(f"/tasks/{S['task']}/request-revision", {"comments": ""}).status_code == 422
    pa.ok("post", f"/tasks/{S['task']}/request-revision", {"comments": "Fix stair width"})
    assert pa.ok("get", f"/tasks/{S['task']}")["status"] == "revision_required"
    notes = S["e1"].ok("get", "/notifications")
    items = notes["items"] if isinstance(notes, dict) else notes
    assert any("Revision required" in n["title"] for n in items)


def test_13_employee_submits_revised_file(menv):
    e1 = S["e1"]
    content = b"%PDF-1.4\n% revised ground floor plan R03\n%%EOF\n"
    up = e1.ok("post", f"/files/{S['file']}/versions", files={"file": ("PRJ26D04-AR-A101-R03.pdf", io.BytesIO(content), "application/pdf")},
               data={"note": "Stair widened", "label": "R03"})
    S["v2"] = up["id"]
    r = e1.ok("post", f"/tasks/{S['task']}/submit", {"comments": "Revised", "file_id": S["file"], "file_version_id": up["id"]})
    assert r["file_version_id"] == up["id"]


def test_14_architect_approves_correct_revision(menv):
    pa = S["pa_c"]
    # approving the stale first version is refused
    r = pa.post(f"/tasks/{S['task']}/approve", {"file_version_id": S["v1"]})
    assert r.status_code == 409
    pa.ok("post", f"/tasks/{S['task']}/approve", {"comments": "Good", "file_version_id": S["v2"]})
    t = pa.ok("get", f"/tasks/{S['task']}")
    assert t["status"] == "approved"
    approved = [x for x in t["reviews"] if x["kind"] == "approved"]
    assert approved and approved[-1]["file_version_id"] == S["v2"]


def test_15_admin_generates_transmittal(menv):
    a = menv.admin
    tr = a.ok("post", "/transmittals", {"project_id": S["project"], "organization": "Fictional Structural Consultant",
                                        "recipient_name": "Test Recipient", "subject": "Ground floor plan issue",
                                        "purpose": "for_approval", "documents": [{"file_id": S["file"], "revision": "R02", "copies": 1}]})
    tid = tr["id"]
    a.ok("post", f"/transmittals/{tid}/submit", {})
    a.ok("post", f"/transmittals/{tid}/approve", {})
    d = a.ok("get", f"/transmittals/{tid}")
    assert d["status"] in ("approved", "issued")
    assert all(len(doc["snapshot"]["sha256"]) == 64 for doc in d["documents"])
    pdf = a.get(f"/transmittals/{tid}/pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    z = a.get(f"/transmittals/{tid}/zip")
    assert z.status_code == 200 and z.content[:2] == b"PK"
    a.ok("post", f"/transmittals/{tid}/delivered", {"delivery_method": "hand_delivery", "confirmation": "Signed copy received"})
    d = a.ok("get", f"/transmittals/{tid}")
    assert d["status"] == "issued" and d["delivered_at"] and d["delivery_method"] == "hand_delivery"
    # issued snapshot is a separate read-only copy in application storage
    snaps = list((menv.data_dir / "issued-documents").rglob("PRJ26D04-AR-A101-R02.pdf"))
    assert snaps and not os.access(snaps[0], os.W_OK)


def test_16_employee_sends_permitted_file(menv):
    e1 = S["e1"]
    # the office shares the working-drawings folder with the project team (folder-level, inherited)
    menv.admin.ok("post", "/files/permissions", {"root_id": S["root"], "rel_path": "DEMO_Residential_Project/05_Working_Drawings",
                                                 "is_folder": True, "principal_type": "project_team", "principal_id": S["project"],
                                                 "actions": ["view", "preview", "download"]})
    r = e1.ok("post", "/transfers", {"to": [S["emp2"]["id"]], "project_id": S["project"], "subject": "Plan for CAD cleanup",
                                    "message": "Please tidy layers", "file_ids": [S["file"]], "ack_required": True})
    S["transfer"] = r["id"]
    # sending a file the sender cannot see is refused (no existence leak)
    bad = e1.post("/transfers", {"to": [S["emp2"]["id"]], "subject": "x", "file_ids": [S["secret_file"]]})
    assert bad.status_code in (403, 404)
    # recipient without access to the file triggers an explicit decision, not a silent share
    lack = e1.post("/transfers", {"to": [S["out"]["id"]], "subject": "x", "file_ids": [S["file"]]})
    assert lack.status_code in (403, 409)


def test_17_recipient_acknowledges(menv):
    e2 = Api(menv.app, "test.emp2", S["emp2"]["pw"])
    inbox = e2.ok("get", "/transfers?box=inbox")
    items = inbox["items"] if isinstance(inbox, dict) else inbox
    assert any(t["id"] == S["transfer"] for t in items)
    e2.ok("post", f"/transfers/{S['transfer']}/acknowledge", {"note": "Received"})
    d = S["e1"].ok("get", f"/transfers/{S['transfer']}")
    rec = next(x for x in d["recipients"] if x["user_id"] == S["emp2"]["id"])
    assert rec["acknowledged_at"]
    # a third party cannot read the transfer
    out = Api(menv.app, "test.out", S["out"]["pw"])
    assert out.get(f"/transfers/{S['transfer']}").status_code in (403, 404)


def test_18_realtime_messages_between_two_sessions(menv):
    e1, e2 = S["e1"], Api(menv.app, "test.emp2", S["emp2"]["pw"])
    ch = e1.ok("post", "/chat/direct", {"user_id": S["emp2"]["id"]})
    S["dm"] = ch["id"]
    with e2.ws() as ws2:
        ws2.send_json({"type": "subscribe", "channel_id": ch["id"]})
        got = ws2.receive_json()
        while got.get("type") != "subscribed":
            got = ws2.receive_json()
        e1.ok("post", f"/chat/channels/{ch['id']}/messages", {"body": "Hello from session one"})
        for _ in range(10):
            evt = ws2.receive_json()
            if evt.get("type") == "message":
                break
        assert evt["type"] == "message" and evt["preview"] == "Hello from session one" and evt["channel_id"] == ch["id"]
    msgs = e2.ok("get", f"/chat/channels/{ch['id']}/messages")
    items = msgs["messages"]
    assert items[-1]["body"] == "Hello from session one"


def test_19_unauthorized_cannot_subscribe(menv):
    out = Api(menv.app, "test.out", S["out"]["pw"])
    with out.ws() as ws:
        ws.send_json({"type": "subscribe", "channel_id": S["dm"]})
        evt = ws.receive_json()
        while evt.get("type") not in ("error", "subscribed"):
            evt = ws.receive_json()
        assert evt["type"] == "error" and evt["code"] == "forbidden"
    assert out.get(f"/chat/channels/{S['dm']}/messages").status_code in (403, 404)
    assert out.post(f"/chat/channels/{S['dm']}/messages", {"body": "intrude"}).status_code in (403, 404)
    # the administrator cannot browse a private direct chat through the normal API either
    assert menv.admin.get(f"/chat/channels/{S['dm']}/messages").status_code in (403, 404)
    # unauthenticated websocket is closed
    anon = Api(menv.app)
    with pytest.raises(Exception):
        with anon.ws() as ws:
            ws.receive_json()


def test_20_employee_requests_leave(menv):
    a, e1 = menv.admin, S["e1"]
    pol = a.ok("post", "/leave/policies", {"category": "Casual (test policy)", "annual_days": 10})
    r = e1.ok("post", "/leave", {"policy_id": pol["id"], "start_date": "2030-03-03", "end_date": "2030-03-04", "reason": "Family event"})
    S["leave"] = r["id"]
    assert e1.post("/leave", {"policy_id": pol["id"], "start_date": "2030-03-05", "end_date": "2030-03-01"}).status_code == 422
    # employees cannot approve their own (or anyone's) leave
    assert e1.post(f"/leave/{r['id']}/decide", {"approve": True}).status_code == 403


def test_21_admin_approves_leave(menv):
    menv.admin.ok("post", f"/leave/{S['leave']}/decide", {"approve": True, "note": "Enjoy"})
    mine = S["e1"].ok("get", "/leave")
    items = mine["items"] if isinstance(mine, dict) else mine
    assert next(x for x in items if x["id"] == S["leave"])["status"] == "approved"


def test_22_employee_submits_timesheet(menv):
    e1 = S["e1"]
    t = e1.ok("post", "/timesheets", {"project_id": S["project"], "task_id": S["task"], "work_date": "2030-01-07", "hours": 6.5,
                                      "notes": "Plan revisions"})
    e1.ok("post", "/timesheets/submit", {"week_start": "2030-01-05"})
    rows = e1.ok("get", "/timesheets?start=2030-01-05&end=2030-01-11")
    items = rows["items"] if isinstance(rows, dict) else rows
    assert next(x for x in items if x["id"] == t["id"])["status"] == "submitted"
    assert e1.post("/timesheets", {"project_id": S["project"], "work_date": "2030-01-07", "hours": 30}).status_code == 422
    menv.admin.ok("post", "/timesheets/decide", {"entry_ids": [t["id"]], "approve": True})


def test_30_source_files_unchanged(menv):
    # rescan + all workflow actions above must not have modified any source file
    menv.admin.ok("post", f"/storage/roots/{S['root']}/scan?wait=true")
    assert tree_digest(menv.storage) == S["before"]
