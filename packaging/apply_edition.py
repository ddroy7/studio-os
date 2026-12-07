"""Apply build-time edition branding (a per-office build) before PyInstaller and Inno Setup run.

    python packaging/apply_edition.py path/to/edition-folder      # or an edition .zip
    python packaging/apply_edition.py --clear                     # back to the neutral template

The edition folder is supplied at build time and is NEVER committed to this repository. It holds:

  edition.json   {
                   "app_name":     "Example Office OS",        # window titles, installer, Start menu, Apps list
                   "company_name": "Example Office",           # pre-filled in the setup wizard (editable)
                   "tagline":      "Short line under the name",
                   "publisher":    "Example Office",           # Apps list "Publisher" (default: company_name)
                   "file_id":      "ExampleOfficeOS",          # exe / setup file names: <file_id>.exe, <file_id>-Setup.exe
                   "install_folder": "Example Office OS",      # C:\\Program Files\\<install_folder>  (default: app_name)
                   "data_folder":  "Example Office OS",        # C:\\ProgramData\\<data_folder>      (default: app_name)
                   "brand": {"primary": "#RRGGBB", "accent": "#RRGGBB", "background": "#RRGGBB", "surface": "#RRGGBB"},
                   "logo":         "logo.png",                 # square PNG, at least 256 x 256
                   "icon":         "icon.png",                 # optional simpler square mark for small Windows icons
                   "app_guid":     ""                          # optional Inno AppId GUID; derived from file_id if empty
                 }
  logo.png       the logo named above

What it writes (all git-ignored, under brand/edition/):
  edition.json + logo   read at runtime: default names, colours and logo (still editable in Settings)
  app.ico               program, installer and shortcut icon
  wizard-small.bmp / wizard-large.bmp   installer wizard images
  edition.iss           Inno Setup defines included by packaging/windows/StudioOS.iss
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import tempfile
import uuid
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "brand" / "edition"
HEX = re.compile(r"#[0-9A-Fa-f]{6}")
BAD_NAME = re.compile(r'[<>:"/\\|?*\'\x00-\x1f]')
FILE_ID = re.compile(r"[A-Za-z][A-Za-z0-9_-]{1,40}")


def fail(msg: str) -> None:
    raise SystemExit(f"apply_edition: {msg}")


def load(src: Path) -> tuple[dict, Path]:
    if src.is_file() and src.suffix.lower() == ".zip":
        tmp = Path(tempfile.mkdtemp(prefix="edition-"))
        with zipfile.ZipFile(src) as z:
            for n in z.namelist():
                if n.startswith("/") or ".." in Path(n).parts:
                    fail(f"unsafe path in zip: {n}")
            z.extractall(tmp)
        cands = list(tmp.rglob("edition.json"))
        if len(cands) != 1:
            fail("the zip must contain exactly one edition.json")
        src = cands[0].parent
    f = src / "edition.json"
    if not f.is_file():
        fail(f"{f} not found")
    return json.loads(f.read_text("utf-8")), src


def validate(ed: dict) -> dict:
    name = str(ed.get("app_name") or "").strip()
    if not name:
        fail("app_name is required")
    out = {
        "app_name": name,
        "company_name": str(ed.get("company_name") or "").strip(),
        "tagline": str(ed.get("tagline") or "").strip(),
        "publisher": str(ed.get("publisher") or ed.get("company_name") or name).strip(),
        "file_id": str(ed.get("file_id") or re.sub(r"[^A-Za-z0-9]", "", name)).strip(),
        "install_folder": str(ed.get("install_folder") or name).strip(),
        "data_folder": str(ed.get("data_folder") or name).strip(),
        "brand": {},
        "logo": "",
    }
    for k in ("app_name", "publisher", "install_folder", "data_folder"):
        if BAD_NAME.search(out[k]) or out[k].endswith((".", " ")):
            fail(f"{k} contains characters Windows or the installer cannot use: {out[k]!r}")
    if not FILE_ID.fullmatch(out["file_id"]):
        fail("file_id must be 2-41 letters/digits/_/- starting with a letter")
    for k, v in (ed.get("brand") or {}).items():
        if k in ("primary", "accent", "background", "surface"):
            if not HEX.fullmatch(str(v)):
                fail(f"brand.{k} must be #RRGGBB")
            out["brand"][k] = str(v).upper()
    guid = str(ed.get("app_guid") or "").strip("{} ")
    out["app_guid"] = str(uuid.UUID(guid)) if guid else str(uuid.uuid5(uuid.NAMESPACE_URL, "studio-os-edition:" + out["file_id"]))
    return out


def square(path: Path):
    from PIL import Image

    im = Image.open(path).convert("RGBA")
    side = max(im.size)
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    sq.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
    return sq


def images(logo: Path, primary: str, icon: Path | None = None) -> None:
    from PIL import Image

    sq = square(logo)
    ic = square(icon) if icon else sq
    ic.resize((256, 256), Image.LANCZOS).save(OUT / "app.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

    def flat(size, bg, logo_px, top=None):
        canvas = Image.new("RGB", size, bg)
        lg = sq.resize((logo_px, logo_px), Image.LANCZOS)
        x = (size[0] - logo_px) // 2
        y = (size[1] - logo_px) // 2 if top is None else top
        canvas.paste(lg, (x, y), lg)
        return canvas

    flat((58, 58), "white", 50).save(OUT / "wizard-small.bmp")
    flat((164, 314), primary or "#1F1F1F", 120, top=40).save(OUT / "wizard-large.bmp")


def iss_escape(v: str) -> str:
    return v.replace('"', "")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("source", nargs="?", help="edition folder or .zip")
    ap.add_argument("--clear", action="store_true", help="remove brand/edition (neutral template build)")
    a = ap.parse_args()
    if OUT.exists():
        shutil.rmtree(OUT)
    if a.clear:
        print("Edition cleared: neutral template build.")
        return 0
    if not a.source:
        ap.error("give an edition folder or zip, or --clear")
    raw, src = load(Path(a.source).expanduser().resolve())
    ed = validate(raw)
    OUT.mkdir(parents=True)
    logo_name = str(raw.get("logo") or "")
    if logo_name:
        lp = (src / logo_name).resolve()
        if src.resolve() not in lp.parents or not lp.is_file():
            fail(f"logo {logo_name!r} not found inside the edition folder")
        if lp.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp"):
            fail("logo must be PNG, JPG or WebP")
        ed["logo"] = "logo" + lp.suffix.lower()
        shutil.copy2(lp, OUT / ed["logo"])
        icon = None
        if raw.get("icon"):
            icon = (src / str(raw["icon"])).resolve()
            if src.resolve() not in icon.parents or not icon.is_file():
                fail(f"icon {raw['icon']!r} not found inside the edition folder")
        images(OUT / ed["logo"], ed["brand"].get("primary", ""), icon)
    (OUT / "edition.json").write_text(json.dumps(ed, indent=2, ensure_ascii=False) + "\n", "utf-8")
    lines = [
        "; Generated by packaging/apply_edition.py — do not commit.",
        f'#define AppName "{iss_escape(ed["app_name"])}"',
        f'#define AppPublisher "{iss_escape(ed["publisher"])}"',
        f'#define FileId "{ed["file_id"]}"',
        f'#define InstallFolder "{iss_escape(ed["install_folder"])}"',
        f'#define DataFolder "{iss_escape(ed["data_folder"])}"',
        '#define AppGuid "{{' + ed["app_guid"].upper() + '}"',
    ]
    if (OUT / "app.ico").exists():
        lines += ['#define EditionIcon "..\\..\\brand\\edition\\app.ico"',
                  '#define WizardSmall "..\\..\\brand\\edition\\wizard-small.bmp"',
                  '#define WizardLarge "..\\..\\brand\\edition\\wizard-large.bmp"']
    (OUT / "edition.iss").write_text("\n".join(lines) + "\n", "utf-8-sig")  # BOM: Inno reads non-ASCII names correctly
    print(json.dumps({k: ed[k] for k in ("app_name", "file_id", "install_folder", "data_folder")}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
