"""Demo data is clearly marked, usable, and removable without touching real records."""
from __future__ import annotations

import json

from conftest import Api


def test_demo_load_use_and_remove(env):
    a = env.admin
    real = a.ok("post", "/projects", {"name": "Real Office Project", "project_type": "residential", "code": "REAL-001"})
    info = a.ok("post", "/demo/load")
    assert info
    assert a.post("/demo/load").status_code == 409
    projects = a.ok("get", "/projects")
    items = projects["items"] if isinstance(projects, dict) else projects
    names = {p["name"] for p in items}
    assert any("Riverside Library" in n for n in names) and any("Cafe Interior" in n for n in names)
    demo = [p for p in items if p.get("is_demo")]
    assert demo and all(p["code"].startswith("PRJ-") and "D0" in p["code"] for p in demo)
    # demo credentials are random, stored only in a private file, never default values
    creds = json.loads((env.data_dir / "configuration" / "demo-credentials.json").read_text())
    assert len({c["password"] for c in creds}) == len(creds)
    pa = next(c for c in creds if c["username"] == "demo.pa")
    pac = Api(env.app, pa["username"], pa["password"])
    assert pac.ok("get", "/tasks/my")
    st = a.ok("get", "/demo/status")
    assert st.get("demo_mode") or st.get("loaded") or st.get("active")
    assert a.post("/demo/remove", {"confirm_text": "remove"}).status_code == 422
    res = a.ok("post", "/demo/remove", {"confirm_text": "REMOVE DEMO DATA"})
    assert res["ok"]
    left = a.ok("get", "/projects")
    left = left["items"] if isinstance(left, dict) else left
    assert [p["id"] for p in left] == [real["id"]]
    assert Api(env.app).c.post("/api/auth/login", json={"username": "demo.pa", "password": pa["password"]}).status_code == 401
