"""Build-time edition branding (packaging/apply_edition.py + app.config EDITION).

Runs in subprocesses because the edition is read once at import time. Uses a fictional
"Example Office" edition; no real company is named in the template.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent

PROBE = r"""
import json, sys
from fastapi.testclient import TestClient
from app.services.bootstrap import migrate, seed_reference_data
from app.config import APP_NAME, get_settings
from app.main import create_app
s = get_settings(); migrate(); seed_reference_data()
c = TestClient(create_app(start_background=False), base_url="http://127.0.0.1:8780")
b = c.get("/api/branding").json()
logo = c.get("/api/branding/logo")
print(json.dumps({"app": APP_NAME, "branding": b, "logo_status": logo.status_code,
                  "logo_files": sorted(p.name for p in (s.data_dir / "configuration").glob("logo.*"))}))
"""


def probe(tmp_path: Path, edition: Path | None) -> dict:
    env = {**os.environ, "STUDIOOS_DATA_DIR": str(tmp_path / "Example+Office OS data")}
    env["STUDIOOS_EDITION_DIR"] = str(edition) if edition else str(tmp_path / "no-edition")
    r = subprocess.run([sys.executable, "-c", PROBE], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout.strip().splitlines()[-1])


def test_neutral_template_without_edition(tmp_path):
    out = probe(tmp_path, None)
    assert out["app"] == "Studio OS"
    assert out["branding"]["edition"] is False
    assert out["branding"]["company_name"] == "Your Studio"
    assert out["logo_status"] == 404


def test_edition_sets_defaults_and_logo(tmp_path):
    from PIL import Image

    ed = tmp_path / "ed"
    ed.mkdir()
    Image.new("RGB", (64, 64), "#336699").save(ed / "mark.png")
    (ed / "edition.json").write_text(json.dumps({
        "app_name": "Example Office OS", "company_name": "Example Office", "tagline": "Sample tagline",
        "data_folder": "Example+Office OS", "brand": {"primary": "#336699"}, "logo": "mark.png"}))
    out = probe(tmp_path, ed)
    assert out["app"] == "Example Office OS"
    b = out["branding"]
    assert b["edition"] is True and b["company_name"] == "Example Office" and b["tagline"] == "Sample tagline"
    assert b["primary"] == "#336699" and b["has_logo"] is True
    assert out["logo_status"] == 200 and out["logo_files"] == ["logo.png"]


def test_apply_edition_validation():
    sys.path.insert(0, str(REPO / "packaging"))
    import apply_edition as ae

    v = ae.validate({"app_name": "Example Office OS", "company_name": "Example Office"})
    assert v["file_id"] == "ExampleOfficeOS" and v["install_folder"] == "Example Office OS"
    assert v["app_guid"] == ae.validate({"app_name": "Example Office OS"})["app_guid"]  # stable across builds
    for bad in ({"app_name": 'Bad"Name'}, {"app_name": "A", "brand": {"primary": "red"}}, {"app_name": "A", "file_id": "1x"}):
        try:
            ae.validate(bad)
        except SystemExit:
            continue
        raise AssertionError(f"accepted {bad}")
