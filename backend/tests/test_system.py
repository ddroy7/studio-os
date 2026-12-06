"""Mandatory scenarios 23-29 plus security regression tests."""
from __future__ import annotations

import os
import shutil
import sqlite3
import time
from pathlib import Path

import pytest

from conftest import Api, _fresh_app, create_employee, strong_password


def _register(env, path=None) -> int:
    root = env.admin.ok("post", "/storage/roots", {"name": "Drive", "path": str(path or env.storage)})
    env.admin.ok("post", f"/storage/roots/{root['id']}/scan?wait=true")
    return root["id"]


def _find(env, name: str):
    return [f for f in env.admin.ok("get", f"/files?q={name}") if f["name"] == name]


def _wait(pred, timeout=15.0):
    end = time.time() + timeout
    while time.time() < end:
        if pred():
            return True
        time.sleep(0.25)
    return False


@pytest.fixture
def watcher():
    from app.storage.watcher import WatchManager

    wm = WatchManager(debounce_seconds=0.3)
    yield wm
    wm.stop()


# 23 ---------------------------------------------------------------------------
def test_23_watcher_detects_new_file(env, watcher):
    rid = _register(env)
    watcher.start()
    assert _wait(lambda: rid in watcher._observers, 10), "observer did not start"
    time.sleep(0.5)
    target = env.storage / "DEMO_Residential_Project" / "03_Concept" / "Concept_Sketch_New.txt"
    target.write_text("new concept sketch notes")
    assert _wait(lambda: bool(_find(env, "Concept_Sketch_New.txt"))), "watcher did not index the new file"


# 24 ---------------------------------------------------------------------------
def test_24_watcher_detects_modified_and_renamed(env, watcher):
    rid = _register(env)
    original = _find(env, "Survey_Points.csv")[0]
    watcher.start()
    assert _wait(lambda: rid in watcher._observers, 10)
    time.sleep(0.5)
    folder = env.storage / "DEMO_Residential_Project" / "02_Site_Survey"
    with open(folder / "Survey_Points.csv", "a") as fh:
        fh.write("99,100.0,200.0,5.5\n")
    assert _wait(lambda: (_find(env, "Survey_Points.csv") or [{}])[0].get("size") != original["size"]), "modification missed"
    os.rename(folder / "Survey_Points.csv", folder / "Survey_Points_Final.csv")
    assert _wait(lambda: bool(_find(env, "Survey_Points_Final.csv"))), "rename missed"
    renamed = _find(env, "Survey_Points_Final.csv")[0]
    assert renamed["id"] == original["id"], "rename should keep the same file record (history preserved)"
    assert not _find(env, "Survey_Points.csv")


def test_24b_reconciliation_scan_detects_changes_without_watcher(env):
    rid = _register(env)
    before = _find(env, "Massing_Sketch.png")[0]
    concept = env.storage / "DEMO_Residential_Project" / "03_Concept"
    os.rename(concept / "Massing_Sketch.png", concept / "Massing_Sketch_v2.png")
    (concept / "Added_Offline.txt").write_text("added while the server was stopped")
    res = env.admin.ok("post", f"/storage/roots/{rid}/scan?wait=true")
    assert res["renamed"] + res["moved"] >= 1 and res["new"] >= 1
    assert _find(env, "Massing_Sketch_v2.png")[0]["id"] == before["id"]


# 25 ---------------------------------------------------------------------------
def test_25_disconnected_storage_keeps_records(env):
    a = env.admin
    pr = a.ok("post", "/projects", {"name": "DEMO Residential Project", "project_type": "residential", "code": "T-9"})
    rid = _register(env)
    count = len(a.ok("get", f"/files?root_id={rid}"))
    moved = env.tmp / "unplugged"
    shutil.move(str(env.storage), str(moved))  # simulate an unplugged drive / unreachable share
    try:
        a.ok("post", f"/storage/roots/{rid}/scan?wait=true")
        root = next(r for r in a.ok("get", "/storage/roots") if r["id"] == rid)
        assert root["status"] == "disconnected"
        assert len(a.ok("get", f"/files?root_id={rid}")) == count, "records must not be deleted"
        assert a.ok("get", f"/projects/{pr['id']}")["name"] == "DEMO Residential Project"
        notes = a.ok("get", "/notifications")
        items = notes["items"] if isinstance(notes, dict) else notes
        assert any("disconnected" in (n["title"] + n.get("body", "")).lower() or "unavailable" in (n["title"] + n.get("body", "")).lower()
                   for n in items)
    finally:
        shutil.move(str(moved), str(env.storage))
    a.ok("post", f"/storage/roots/{rid}/scan?wait=true")
    root = next(r for r in a.ok("get", "/storage/roots") if r["id"] == rid)
    assert root["status"] == "online"


# 26 ---------------------------------------------------------------------------
def test_26_backup_and_isolated_restore(env):
    a = env.admin
    a.ok("post", "/projects", {"name": "Backup Probe Project", "project_type": "other", "code": "T-B1"})
    b = a.ok("post", "/backups")
    assert b["status"] in ("ok", "verified", "completed") and len(b["sha256"]) == 64 and Path(b["path"]).exists()
    v = a.ok("post", f"/backups/{b['id']}/verify")
    assert v.get("ok", True)
    res = a.ok("post", f"/backups/{b['id']}/test-restore")
    assert res["ok"] and res["counts"].get("projects", 0) >= 1
    # the backup is a self-contained, consistent database file
    con = sqlite3.connect(b["path"])
    try:
        assert con.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert con.execute("SELECT count(*) FROM projects WHERE name='Backup Probe Project'").fetchone()[0] == 1
    finally:
        con.close()
    # live restore requires the typed confirmation
    assert a.post(f"/backups/{b['id']}/restore", {"confirm_text": "yes"}).status_code in (400, 422)
    # tampered backups are detected
    with open(b["path"], "r+b") as fh:
        fh.seek(200)
        fh.write(b"\x00garbage\x00")
    bad = a.post(f"/backups/{b['id']}/verify").json()
    assert bad.get("ok") is False or "mismatch" in str(bad).lower() or bad.get("status") == "failed"


# 27 ---------------------------------------------------------------------------
def test_27_restart_preserves_data(env):
    from fastapi.testclient import TestClient

    from app import db

    a = env.admin
    pr = a.ok("post", "/projects", {"name": "Persistence Check", "project_type": "other", "code": "T-P1"})
    rec, pw = create_employee(a, "Persistent Person", "persist.user")
    db.reset_engine()  # simulate process stop
    app2 = _fresh_app(env.data_dir)
    with TestClient(app2, base_url="http://127.0.0.1:8780") as c:
        assert c.get("/api/setup/status").json()["needs_setup"] is False
    admin2 = Api(app2, "root.admin", env.admin_password)
    assert admin2.ok("get", f"/projects/{pr['id']}")["name"] == "Persistence Check"
    Api(app2, "persist.user", pw)  # login still works with the changed password
    # old session cookie from before the restart is still valid server-side (sessions are stored in the DB)
    assert Api(app2).c.get("/api/auth/me").status_code == 401


# 28 ---------------------------------------------------------------------------
def test_28_search_does_not_leak(env):
    a = env.admin
    secret = a.ok("post", "/projects", {"name": "Zephyr Confidential Tower", "project_type": "commercial", "code": "T-S1",
                                        "description": "zephyr private"})
    _register(env)
    rec, pw = create_employee(a, "Search Tester", "search.tester")
    e = Api(env.app, "search.tester", pw)
    res = e.ok("get", "/search?q=Zephyr")
    flat = str(res)
    assert "Zephyr" not in flat, flat[:300]
    assert "Fee_Notes" not in str(e.ok("get", "/search?q=Fee_Notes"))
    assert not e.ok("get", "/files?q=CONFIDENTIAL")
    # admin can find it, proving the index contains it
    assert "Zephyr" in str(a.ok("get", "/search?q=Zephyr"))
    # employees directory search never exposes private HR fields
    a.ok("patch", f"/employees/{rec['id']}", {"hr_notes": "zephyrhrnote", "personal_phone": "000"})
    assert "zephyrhrnote" not in str(e.ok("get", "/search?q=zephyrhrnote"))
    assert "zephyrhrnote" not in str(e.get(f"/employees/{rec['id']}").text)
    assert secret["id"]


# 29 ---------------------------------------------------------------------------
def test_29_path_traversal_and_symlink_escape(env):
    a = env.admin
    outside = env.tmp / "outside-secret"
    outside.mkdir()
    (outside / "passwords.txt").write_text("not for indexing")
    link_dir = env.storage / "Misc_Shared" / "escape_link"
    try:
        os.symlink(outside, link_dir)
        os.symlink(outside / "passwords.txt", env.storage / "Misc_Shared" / "escape_file.txt")
        can_link = True
    except OSError:  # Windows without Developer Mode / SeCreateSymbolicLinkPrivilege
        can_link = False
    rid = _register(env)
    assert not _find(env, "passwords.txt"), "symlinked content outside the root must not be indexed"
    assert not _find(env, "escape_file.txt")
    for bad in ("../", "../../etc", "DEMO_Residential_Project/../../outside-secret", "/etc", "..\\..\\Windows", "a/\x00b"):
        r = a.get("/files/tree", params={"root_id": rid, "path": bad})
        assert r.status_code in (400, 404, 422), (bad, r.status_code)
        r = a.post("/files/permissions", {"root_id": rid, "rel_path": bad, "principal_type": "role", "principal_value": "employee",
                                          "actions": ["view"]})
        assert r.status_code in (400, 404, 422), (bad, r.status_code)
        r = a.post("/storage/mappings/manual", {"root_id": rid, "rel_path": bad, "project_id": 1})
        assert r.status_code in (400, 404, 422), (bad, r.status_code)
    from app.storage.paths import UnsafePathError, safe_join

    with pytest.raises(UnsafePathError):
        safe_join(str(env.storage), "../outside-secret/passwords.txt")
    if can_link:
        with pytest.raises(UnsafePathError):
            safe_join(str(env.storage), "Misc_Shared/escape_link/passwords.txt")
    # a file that is later replaced by a symlink pointing outside is refused at download time
    f = _find(env, "Office_Templates_README.txt") or [x for x in a.ok("get", "/files?q=Misc") if not x.get("is_dir")]
    if f and can_link:
        target = env.storage / f[0]["rel_path"]
        target.unlink()
        os.symlink(outside / "passwords.txt", target)
        r = a.get(f"/files/{f[0]['id']}/download")
        assert r.status_code in (400, 403, 404, 410) and b"not for indexing" not in r.content


# security regressions -----------------------------------------------------------
def test_csrf_required_for_unsafe_methods(env):
    a = env.admin
    tok = a.c.headers.pop("x-csrf-token")
    assert a.post("/projects", {"name": "x", "project_type": "other"}).status_code == 403
    a.c.headers["x-csrf-token"] = "forged"
    assert a.post("/projects", {"name": "x", "project_type": "other"}).status_code == 403
    a.c.headers["x-csrf-token"] = tok


def test_login_rate_limit_and_lockout(env):
    c = Api(env.app)
    codes = [c.c.post("/api/auth/login", json={"username": "root.admin", "password": "wrong-password-1"}).status_code
             for _ in range(10)]
    assert 429 in codes, codes
    from app.security.auth import login_limiter

    login_limiter._hits.clear()


def test_temporary_password_must_be_changed(env):
    rec = env.admin.ok("post", "/employees", {"full_name": "Temp Pw", "account": {"username": "temp.pw", "role": "employee"}})
    c = Api(env.app, "temp.pw", rec["temporary_password"])
    assert c.ok("get", "/auth/me")["user"]["must_change_password"] is True
    assert c.get("/projects").status_code == 403
    assert c.post("/auth/password", {"current_password": rec["temporary_password"], "new_password": "short"}).status_code == 422
    c.ok("post", "/auth/password", {"current_password": rec["temporary_password"], "new_password": strong_password()})
    assert c.get("/projects").status_code == 200


def test_deactivation_revokes_sessions(env):
    rec, pw = create_employee(env.admin, "Leaver", "leaver")
    c = Api(env.app, "leaver", pw)
    assert c.get("/auth/me").status_code == 200
    env.admin.ok("post", f"/users/{rec['user_id']}/active", {"active": False})
    assert c.get("/auth/me").status_code == 401
    r = Api(env.app).c.post("/api/auth/login", json={"username": "leaver", "password": pw})
    assert r.status_code in (401, 403)


def test_employee_blocked_from_admin_endpoints(env):
    rec, pw = create_employee(env.admin, "Plain Employee", "plain.emp")
    e = Api(env.app, "plain.emp", pw)
    for path in ("/users", "/backups", "/audit", "/storage/roots", "/diagnostics", "/clients", "/demo/status"):
        assert e.get(path).status_code == 403, path
    assert e.patch("/settings", {"company_name": "Hacked"}).status_code == 403
    assert e.post("/backups").status_code == 403
    assert e.patch(f"/users/{rec['user_id']}/role", {"role": "super_admin"}).status_code in (403, 405)
    assert e.put(f"/users/{rec['user_id']}/permissions", {"permissions": ["users.manage"]}).status_code == 403
    # salary is never exposed without salary.view, even for one's own record
    env.admin.ok("post", f"/employees/{rec['id']}/salary", {"effective_date": "2026-01-01", "monthly_amount": 50000})
    assert "50000" not in e.get(f"/employees/{rec['id']}").text


def test_admin_without_salary_permission_cannot_see_salary(env):
    rec, pw = create_employee(env.admin, "Office Admin", "office.admin", role="admin")
    target, _ = create_employee(env.admin, "Paid Person", "paid.person")
    env.admin.ok("post", f"/employees/{target['id']}/salary", {"effective_date": "2026-01-01", "monthly_amount": 77777})
    oa = Api(env.app, "office.admin", pw)
    assert "77777" not in oa.get(f"/employees/{target['id']}").text
    assert oa.post(f"/employees/{target['id']}/salary", {"effective_date": "2026-02-01", "monthly_amount": 1}).status_code == 403


def test_deny_overrides_allow(env):
    a = env.admin
    pr = a.ok("post", "/projects", {"name": "DEMO Residential Project", "project_type": "residential", "code": "T-D1"})
    rid = _register(env)
    m = next(x for x in a.ok("get", f"/storage/mappings?root_id={rid}") if x["rel_path"].endswith("DEMO_Residential_Project"))
    a.ok("post", f"/storage/mappings/{m['id']}/approve", {"project_id": pr["id"]})
    rec, pw = create_employee(a, "Team Member", "team.member")
    a.ok("post", f"/projects/{pr['id']}/members", {"user_id": rec["user_id"], "project_role": "designer"})
    a.ok("post", "/files/permissions", {"root_id": rid, "rel_path": "DEMO_Residential_Project", "principal_type": "project_team",
                                        "principal_id": pr["id"], "actions": ["view", "preview", "download"]})
    a.ok("post", "/files/permissions", {"root_id": rid, "rel_path": "DEMO_Residential_Project/00_Administration",
                                        "principal_type": "user", "principal_id": rec["user_id"], "actions": ["view"], "effect": "deny"})
    e = Api(env.app, "team.member", pw)
    names = {f["name"] for f in e.ok("get", "/files")}
    assert "Client_Brief_v1.pdf" in names
    assert "Fee_Notes_CONFIDENTIAL.txt" not in names


def test_uploads_are_never_served_inline_as_html(env):
    a = env.admin
    pr = a.ok("post", "/projects", {"name": "DEMO Residential Project", "project_type": "residential", "code": "T-U1"})
    rid = _register(env)
    f = _find(env, "Meeting_Notes_01.txt")[0]
    r = a.get(f"/files/{f['id']}/download")
    assert r.headers.get("x-content-type-options") == "nosniff"
    assert "attachment" in r.headers.get("content-disposition", "")
    assert pr and rid


def test_server_binds_localhost_by_default(env):
    from app.config import get_settings

    assert get_settings().bind_host == "127.0.0.1"
    assert env.admin.post("/settings/network", {"lan_enabled": True}).status_code in (400, 422)  # needs explicit confirmation


def test_dashboard_never_lists_unauthorized_file_names(env):
    _register(env)
    rec, pw = create_employee(env.admin, "Dashboard PM", "dash.pm", role="project_manager")
    pm = Api(env.app, "dash.pm", pw)
    r = pm.get("/dashboard/admin")
    assert r.status_code == 200
    assert "Fee_Notes_CONFIDENTIAL" not in r.text and "Client_Brief" not in r.text


def test_storage_removal_refused_when_history_depends_on_it(env):
    a = env.admin
    rid = _register(env)
    f = _find(env, "Survey_Points.csv")[0]
    a.ok("post", f"/files/{f['id']}/comments", {"body": "keep this history"})
    assert a.delete(f"/storage/roots/{rid}").status_code == 409
    assert _find(env, "Survey_Points.csv")


def test_lan_requires_confirmation_in_setup(tmp_path):
    from fastapi.testclient import TestClient

    from conftest import _fresh_app

    (tmp_path / "d").mkdir()
    app = _fresh_app(tmp_path / "d")
    with TestClient(app, base_url="http://127.0.0.1:8780") as c:
        body = {"install_mode": "server", "admin": {"full_name": "X Admin", "username": "x.admin", "password": strong_password()},
                "lan_enabled": True}
        assert c.post("/api/setup/complete", json=body).status_code == 422
    from app import db

    db.reset_engine()


def test_nav_counts_are_scoped_to_the_user(env):
    """Sidebar counters (v0.1.1) count only the caller's own work and need a session."""
    from conftest import Api, create_employee

    c = env.admin.ok("get", "/nav/counts")
    assert set(c) == {"my_tasks", "approvals", "transfers", "messenger"}
    assert all(isinstance(v, int) and v >= 0 for v in c.values())
    _, pw = create_employee(env.admin, "Counter Test", "counter.test")
    e = Api(env.admin.c.app, "counter.test", pw)
    ec = e.ok("get", "/nav/counts")
    assert ec == {"my_tasks": 0, "approvals": 0, "transfers": 0, "messenger": 0}
    assert Api(env.admin.c.app).get("/nav/counts").status_code == 401
