"""Assemble release artifacts after PyInstaller (and, on Windows, Inno Setup) have run.

    python packaging/build_release.py --version 0.2.0

Produces in dist/release/:
  StudioOS-Portable.zip   (the PyInstaller folder + portable.flag → data stays next to the exe)
  StudioOS-Setup.exe      (copied from dist/installer if it was built)
  SHA256SUMS.txt
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def edition() -> dict:
    f = ROOT / "brand" / "edition" / "edition.json"
    ed = json.loads(f.read_text("utf-8")) if f.is_file() else {}
    return {"file_id": ed.get("file_id") or "StudioOS", "app_name": ed.get("app_name") or "Studio OS"}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", required=True)
    args = ap.parse_args()
    ed = edition()
    fid, name = ed["file_id"], ed["app_name"]
    app_dir = DIST / fid
    if not app_dir.is_dir():
        raise SystemExit(f"dist/{fid} not found — run PyInstaller first")
    out = DIST / "release"
    out.mkdir(parents=True, exist_ok=True)
    portable = out / f"{fid}-Portable.zip"
    with zipfile.ZipFile(portable, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(app_dir.rglob("*")):
            if f.is_file():
                z.write(f, Path(fid) / f.relative_to(app_dir))
        z.writestr(f"{fid}/portable.flag", "Data is stored in the 'data' folder next to this file.\n")
        z.writestr(f"{fid}/README-PORTABLE.txt",
                   f"{name} {args.version} — portable testing build\n\n"
                   "1. Extract this folder anywhere you can write (not Program Files).\n"
                   f"2. Run {fid}.exe and click 'Open {name}'.\n"
                   "3. Data is kept in the 'data' subfolder. Copy that folder to keep it.\n"
                   "Windows SmartScreen may warn because this build is not code-signed; see docs/WINDOWS-INSTALLATION.md.\n")
    setup = DIST / "installer" / f"{fid}-Setup.exe"
    files = [portable]
    if setup.exists():
        shutil.copy2(setup, out / setup.name)
        files.append(out / setup.name)
    (out / "SHA256SUMS.txt").write_text("".join(f"{sha256(f)}  {f.name}\n" for f in files), newline="\n")  # LF on every OS
    print((out / "SHA256SUMS.txt").read_text())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
