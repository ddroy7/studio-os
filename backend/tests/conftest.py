"""Shared fixtures: every test module gets an isolated data directory and database.

Nothing here touches real office files: storage roots are temporary folders built by
the fixtures themselves (a copy of the repository's synthetic demo-storage tree).
"""
from __future__ import annotations

import os
import secrets
import shutil
import sys
from dataclasses import dataclass, field
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent
sys.path.insert(0, str(BACKEND))
# Tests always check the neutral template, even when a build has applied an edition (brand/edition/).
os.environ["STUDIOOS_EDITION_DIR"] = str(REPO / ".no-edition-in-tests")
os.environ.pop("STUDIOOS_DEMO_PACK", None)  # demo-pack tests place their own pack in the test data folder

from fastapi.testclient import TestClient  # noqa: E402


def strong_password() -> str:
    return "Tp-" + secrets.token_urlsafe(12)


class Api:
    """A TestClient bound to one signed-in user (own cookie jar + CSRF header)."""

    def __init__(self, app, username: str | None = None, password: str | None = None):
        self.c = TestClient(app, base_url="http://127.0.0.1:8780")
        self.username = username
        self.user: dict = {}
        if username:
            self.login(username, password)

    def login(self, username: str, password: str):
        r = self.c.post("/api/auth/login", json={"username": username, "password": password})
        assert r.status_code == 200, r.text
        data = r.json()
        self.c.headers["x-csrf-token"] = data["csrf_token"]
        self.user = data["user"]
        self.username = username
        return data

    def ws(self):
        """Open the live-update websocket with this user's session cookie (as a browser would)."""
        tok = self.c.cookies.get("studioos_session")
        return self.c.websocket_connect("/api/ws", headers={"cookie": f"studioos_session={tok}"} if tok else {})

    def get(self, path, **kw):
        return self.c.get("/api" + path, **kw)

    def post(self, path, json=None, **kw):
        return self.c.post("/api" + path, json=json if json is not None else ({} if "files" not in kw and "data" not in kw else None), **kw)

    def patch(self, path, json=None, **kw):
        return self.c.patch("/api" + path, json=json or {}, **kw)

    def put(self, path, json=None, **kw):
        return self.c.put("/api" + path, json=json or {}, **kw)

    def delete(self, path, **kw):
        return self.c.delete("/api" + path, **kw)

    def ok(self, method: str, path: str, *a, status: int = 200, **kw):
        r = getattr(self, method)(path, *a, **kw)
        assert r.status_code == status, f"{method.upper()} {path} -> {r.status_code}: {r.text[:400]}"
        return r.json() if r.headers.get("content-type", "").startswith("application/json") else r


@dataclass
class Env:
    app: object
    data_dir: Path
    tmp: Path
    admin: Api
    admin_password: str
    storage: Path
    extra: dict = field(default_factory=dict)

    def new_client(self, username=None, password=None) -> Api:
        return Api(self.app, username, password)


def _fresh_app(data_dir: Path):
    os.environ["STUDIOOS_DATA_DIR"] = str(data_dir)
    from app import config, db
    from app.security.auth import login_limiter

    db.reset_engine()
    config.set_settings(config.Settings())
    login_limiter._hits.clear()
    from app.main import create_app

    return create_app(start_background=False)


def make_env(tmp: Path) -> tuple[Env, TestClient]:
    data = tmp / "data"
    data.mkdir(parents=True, exist_ok=True)
    storage = tmp / "office-drive"
    shutil.copytree(REPO / "demo-storage" / "Projects", storage)
    app = _fresh_app(data)
    lifespan = TestClient(app, base_url="http://127.0.0.1:8780")
    lifespan.__enter__()  # runs migrations + reference data
    pw = strong_password()
    r = lifespan.post("/api/setup/complete", json={
        "install_mode": "server", "admin": {"full_name": "Test Super Admin", "username": "root.admin", "password": pw},
        "backup_dir": "", "project_folders": [], "lan_enabled": False})
    assert r.status_code == 200, r.text
    admin = Api(app, "root.admin", pw)
    return Env(app=app, data_dir=data, tmp=tmp, admin=admin, admin_password=pw, storage=storage), lifespan


@pytest.fixture
def env(tmp_path):
    e, lc = make_env(tmp_path)
    yield e
    lc.__exit__(None, None, None)
    from app import db

    db.reset_engine()


@pytest.fixture(scope="module")
def menv(tmp_path_factory):
    e, lc = make_env(tmp_path_factory.mktemp("flow"))
    yield e
    lc.__exit__(None, None, None)
    from app import db

    db.reset_engine()


def create_employee(admin: Api, full_name: str, username: str, role: str = "employee", **extra) -> tuple[dict, str]:
    """Creates employee + account, then performs the forced first password change. Returns (record, password)."""
    body = {"full_name": full_name, "designation": extra.pop("designation", "Junior Architect"),
            "account": {"username": username, "role": role}, **extra}
    rec = admin.ok("post", "/employees", body)
    assert rec["temporary_password"]
    c = Api(admin.c.app, username, rec["temporary_password"])
    new_pw = strong_password()
    c.ok("post", "/auth/password", {"current_password": rec["temporary_password"], "new_password": new_pw})
    return rec, new_pw
