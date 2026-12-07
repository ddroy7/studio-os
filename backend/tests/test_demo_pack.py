"""Demo packs: office-specific demonstration data supplied outside the repository (services/demo_pack.py)."""
from __future__ import annotations

import json
import struct
import zlib

from conftest import Api


def _png(path):
    raw = b"\x00\xff\x00\x00"
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
                     + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


PACK = {
    "format": 1,
    "name": "Example Office sample data",
    "description": "Fictional test pack.",
    "banner": "Example Office demonstration - sample data",
    "departments": ["Design", "Delivery"],
    "people": [
        {"username": "ex.lead", "full_name": "Pat Example", "designation": "Lead (sample)", "role": "project_manager", "department": "Design"},
        {"username": "ex.staff", "full_name": "Sam Example", "designation": "Designer (sample)", "role": "employee", "department": "Delivery", "capacity": 20},
    ],
    "admin_employee": {"full_name": "Example Admin", "designation": "Management (sample)", "department": "Delivery"},
    "consultants": [{"key": "eng", "name": "Sample Engineers", "category": "structural_engineer"}],
    "all_project_viewers": ["@admin"],
    "projects": [
        {"code": "EX-01", "name": "Example Pavilion", "location": "Nowhere", "type": "institutional", "status": "active",
         "template": "standard", "phase_index": 2, "progress": 40, "start_day": -30, "target_day": 60, "manager": "ex.lead",
         "cover": "covers/EX-01.png", "source": "https://example.invalid/pavilion", "data_origin": "public_verified",
         "folder": "EX-01_Example_Pavilion",
         "team": [{"user": "ex.lead", "role": "manager", "can_approve": True}, {"user": "ex.staff", "role": "member"}],
         "consultants": [{"key": "eng", "role": "Structural"}],
         "milestones": [{"title": "Issue (sample)", "day": 10}]},
    ],
    "tasks": [
        {"key": "t1", "project": "EX-01", "title": "Plan revision", "assignees": ["ex.staff"], "status": "submitted",
         "due_day": 1, "hours": 30, "reviewer": "ex.lead"},
        {"project": "EX-01", "title": "Overdue check", "assignees": ["ex.staff"], "status": "in_progress", "due_day": -2},
    ],
    "meetings": [{"project": "EX-01", "title": "Review (sample)", "kind": "client", "day": 1, "hour": 11, "end_hour": 12, "by": "ex.lead"}],
    "attendance_today": [{"user": "ex.staff", "check_in": "09:10"}],
    "leave": [{"user": "ex.staff", "start_day": 5, "days": 2, "status": "pending"}],
    "time_entries": [{"user": "ex.staff", "project": "EX-01", "task": "t1", "day": -1, "hours": 3}],
    "storage": {"name": "Sample drive", "folder": "storage", "approve_folders": ["EX-01_Example_Pavilion"],
                "drawings": [{"project": "EX-01", "number": "EX-A101", "title": "Plan", "current": "R02", "by": "ex.staff",
                              "revisions": {"R01": "EX-01_Example_Pavilion/EX-A101-R01.pdf", "R02": "EX-01_Example_Pavilion/EX-A101-R02.pdf"}}]},
    "project_channels": ["EX-01"],
    "announcement": {"by": "ex.lead", "body": "Welcome (sample)."},
    "messages": [{"project": "EX-01", "by": "ex.staff", "body": "Plan is in for review."}],
    "notifications": [{"title": "Plan submitted", "link": "/projects/{project:EX-01}"}],
    "activity": [{"by": "ex.staff", "action": "task.submit", "summary": "Submitted plan", "project": "EX-01"}],
}


def _write_pack(base):
    d = base / "demo-pack"
    (d / "covers").mkdir(parents=True)
    _png(d / "covers" / "EX-01.png")
    f = d / "storage" / "EX-01_Example_Pavilion"
    f.mkdir(parents=True)
    for r in ("R01", "R02"):
        (f / f"EX-A101-{r}.pdf").write_bytes(b"%PDF-1.4\n% sample\n%%EOF\n")
    (d / "pack.json").write_text(json.dumps(PACK), "utf-8")
    return d


def test_pack_replaces_builtin_demo_and_is_removable(env):
    a = env.admin
    assert a.ok("get", "/setup/status")["demo_pack"] is None
    _write_pack(env.data_dir)
    info = a.ok("get", "/setup/status")["demo_pack"]
    assert info["name"] == "Example Office sample data" and info["projects"] == 1 and info["people"] == 2
    assert a.ok("get", "/demo/status")["pack"]["name"] == info["name"]

    res = a.ok("post", "/demo/load")
    assert res["pack"] == "Example Office sample data"
    items = a.ok("get", "/projects")
    items = items["items"] if isinstance(items, dict) else items
    assert [p["code"] for p in items] == ["EX-01"]  # the pack, not the built-in demo
    pr = items[0]
    assert pr["cover_url"] and a.c.get(pr["cover_url"]).status_code == 200
    assert (env.data_dir / "project-covers" / "EX-01.png").is_file()
    me = a.ok("get", "/auth/me")
    assert me["settings"]["demo_banner"] == PACK["banner"]

    creds = json.loads((env.data_dir / "configuration" / "demo-credentials.json").read_text())
    assert {c["username"] for c in creds} == {"ex.lead", "ex.staff"} and len({c["password"] for c in creds}) == 2
    staff = Api(env.app, "ex.staff", next(c["password"] for c in creds if c["username"] == "ex.staff"))
    mine = staff.ok("get", "/tasks/my")
    titles = {t["title"] for group in mine.values() for t in group}
    assert "Plan revision" in titles

    reg = a.ok("get", f"/drawings?project_id={pr['id']}")
    reg = reg["items"] if isinstance(reg, dict) else reg
    assert any(d["drawing_number"] == "EX-A101" and d["current_revision"] == "R02" for d in reg)

    res = a.ok("post", "/demo/remove", {"confirm_text": "REMOVE DEMO DATA"})
    assert res["ok"]
    left = a.ok("get", "/projects")
    left = left["items"] if isinstance(left, dict) else left
    assert left == []
    assert not (env.data_dir / "project-covers" / "EX-01.png").exists()
    assert a.ok("get", "/auth/me")["settings"]["demo_banner"] == ""


def test_bad_pack_is_ignored_by_setup_and_rejected_on_load(env):
    d = env.data_dir / "demo-pack"
    d.mkdir()
    (d / "pack.json").write_text('{"format": 99}', "utf-8")
    assert env.admin.ok("get", "/setup/status")["demo_pack"] is None
    env.admin.ok("post", "/demo/load")  # an unreadable pack falls back to the built-in fictional demo
    items = env.admin.ok("get", "/projects")
    items = items["items"] if isinstance(items, dict) else items
    assert any("Riverside Library" in p["name"] for p in items)
