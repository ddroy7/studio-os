"""Template behaviour (0.2.0): neutral branding, per-office company name, cover photos, department workload."""
from __future__ import annotations

import io

from PIL import Image

from conftest import Api, create_employee


def _jpeg(color=(120, 140, 160), size=(2400, 1200)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, "JPEG")
    return buf.getvalue()


def test_public_branding_names_no_company_by_default(env):
    anon = Api(env.app)
    b = anon.c.get("/api/branding").json()
    assert set(b) >= {"company_name", "app_name", "tagline", "has_logo"}
    assert b["app_name"] == "Studio OS"
    # the setup in conftest supplies no company name, so the neutral default is shown
    assert b["company_name"] == "Your Studio"
    assert b["has_logo"] is False


def test_company_name_can_be_changed_in_settings(env):
    env.admin.ok("patch", "/settings", {"values": {"company_name": "Example Architects"}})
    assert Api(env.app).c.get("/api/branding").json()["company_name"] == "Example Architects"


def test_setup_stores_the_company_name(tmp_path):
    from fastapi.testclient import TestClient

    from conftest import _fresh_app, strong_password

    data = tmp_path / "data"
    data.mkdir()
    app = _fresh_app(data)
    with TestClient(app, base_url="http://127.0.0.1:8780") as c:
        r = c.post("/api/setup/complete", json={
            "install_mode": "server", "company_name": "  Example Studio Ltd.  ",
            "admin": {"full_name": "Owner", "username": "owner.admin", "password": strong_password()}})
        assert r.status_code == 200, r.text
        assert c.get("/api/branding").json()["company_name"] == "Example Studio Ltd."


def test_project_cover_upload_serve_and_remove(env):
    a = env.admin
    pr = a.ok("post", "/projects", {"name": "Cover Test", "project_type": "residential", "code": "CVR-001"})
    assert a.get(f"/projects/{pr['id']}/cover").status_code == 404
    r = a.ok("post", f"/projects/{pr['id']}/cover", files={"file": ("photo.jpg", io.BytesIO(_jpeg()), "image/jpeg")})
    url = r["cover_url"]
    got = a.ok("get", f"/projects/{pr['id']}")
    assert got["cover_url"] == url
    img = a.get(url.removeprefix("/api"))
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg"
    assert max(Image.open(io.BytesIO(img.content)).size) <= 1600  # re-encoded, downsized
    bad = a.post(f"/projects/{pr['id']}/cover", files={"file": ("notes.jpg", io.BytesIO(b"not an image"), "image/jpeg")})
    assert bad.status_code == 422
    # an ordinary employee cannot change it
    _, pw = create_employee(a, "Cover Employee", "cover.employee")
    e = Api(env.app, "cover.employee", pw)
    assert e.post(f"/projects/{pr['id']}/cover", files={"file": ("p.jpg", io.BytesIO(_jpeg()), "image/jpeg")}).status_code in (403, 404)
    a.ok("delete", f"/projects/{pr['id']}/cover")
    assert a.ok("get", f"/projects/{pr['id']}")["cover_url"] == ""
    assert not list((env.data_dir / "project-covers").glob("*.jpg"))


def test_dashboard_has_department_workload(env):
    d = env.admin.ok("get", "/dashboard/admin")
    assert isinstance(d["department_workload"], list)
    for row in d["department_workload"]:
        assert {"department", "people", "active_tasks", "overdue", "load_pct"} <= set(row)
    assert all("cover_url" in p for p in d["project_progress"])
