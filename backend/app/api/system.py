"""Reports, settings, network mode, backup & restore, demo data, diagnostics, health."""
from __future__ import annotations

import csv
import io
import platform
import sys
from datetime import date

from fastapi import APIRouter, File, UploadFile
from fastapi.responses import Response
from sqlalchemy import func, select, text

from ..config import APP_VERSION, get_settings
from ..models import BackupRecord, StorageRoot, User
from ..reports import builder
from ..reports.pdf import table_pdf
from ..services import backup as bk
from ..services.common import DEFAULT_SETTINGS, all_settings, set_setting
from .auth import lan_addresses
from .deps import (Depends, HTTPException, In, Principal, Request, Session, audit, client_ip, current_principal, get_db,
                   get_or_404, require, row_dict)

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    from ..services.bootstrap import current_revision

    return {"status": "ok", "version": APP_VERSION, "schema": current_revision(get_settings().database_path)}


# ---------------------------------------------------------------- reports
@router.get("/reports")
def list_reports(p: Principal = Depends(current_principal)):
    return builder.available(p)


@router.get("/reports/{key}")
def run_report(key: str, fmt: str = "json", start: date | None = None, end: date | None = None,
               project_id: int | None = None, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    title, cols, rows = builder.build(db, p, key, start, end, project_id)
    fname = f"{key}-{date.today():%Y%m%d}"
    if fmt == "csv":
        s = io.StringIO()
        w = csv.writer(s)
        w.writerow(cols)
        w.writerows([[("" if v is None else v) for v in r] for r in rows])
        return Response(s.getvalue().encode("utf-8-sig"), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="{fname}.csv"'})
    if fmt == "xlsx":
        from openpyxl import Workbook

        wb = Workbook()
        ws = wb.active
        ws.title = title[:30]
        ws.append(cols)
        for r in rows:
            ws.append([v if isinstance(v, (int, float)) or v is None else str(v) for v in r])
        buf = io.BytesIO()
        wb.save(buf)
        return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="{fname}.xlsx"'})
    if fmt == "pdf":
        return Response(table_pdf(db, title, cols, rows), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="{fname}.pdf"'})
    return {"title": title, "columns": cols, "rows": [[str(v) if isinstance(v, date) else v for v in r] for r in rows]}


# ---------------------------------------------------------------- settings
EDITABLE = {"company_name", "app_name", "tagline", "brand", "timezone", "currency", "project_code_format",
            "drawing_name_pattern", "work_hours", "weekly_holidays", "default_weekly_capacity_hours",
            "deadline_warning_days", "backup", "message_retention_days"}


@router.get("/settings")
def get_all(p: Principal = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    s = get_settings()
    st = all_settings(db)
    st["server"] = {"data_dir": str(s.data_dir), "database_path": str(s.database_path), "backup_dir": str(s.backup_dir),
                    "port": s.file.port, "lan_enabled": s.file.lan_enabled, "bind_host": s.bind_host,
                    "lan_addresses": lan_addresses(), "https": s.secure_cookies, "max_upload_mb": s.file.max_upload_mb,
                    "session_hours": s.file.session_hours}
    return st


class SettingsIn(In):
    values: dict


@router.patch("/settings")
def update_settings(body: SettingsIn, request: Request, p: Principal = Depends(require("settings.manage")),
                    db: Session = Depends(get_db)):
    bad = set(body.values) - EDITABLE
    if bad:
        raise HTTPException(422, f"Not editable: {', '.join(sorted(bad))}")
    if "project_code_format" in body.values:
        try:
            body.values["project_code_format"].format(year=2026, yy="26", seq=1)
        except Exception:
            raise HTTPException(422, "Invalid project code format. Use {year}, {yy} and {seq:03d}.")
    if "timezone" in body.values:
        from zoneinfo import ZoneInfo

        try:
            ZoneInfo(body.values["timezone"])
        except Exception:
            raise HTTPException(422, "Unknown timezone")
    if "brand" in body.values:
        import re

        for k in ("primary", "accent", "background", "surface"):
            v = body.values["brand"].get(k)
            if v and not re.fullmatch(r"#[0-9A-Fa-f]{6}", v):
                raise HTTPException(422, f"Brand colour {k} must be #RRGGBB")
        body.values["brand"] = {**DEFAULT_SETTINGS["brand"], **all_settings(db).get("brand", {}), **body.values["brand"]}
    for k, v in body.values.items():
        set_setting(db, k, v)
    audit(db, p.id, "settings.update", "settings", None, ", ".join(body.values), ip=client_ip(request))
    db.commit()
    return {"ok": True}


class NetworkIn(In):
    lan_enabled: bool
    port: int | None = None
    confirm: bool = False


@router.post("/settings/network")
def set_network(body: NetworkIn, request: Request, p: Principal = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    """Explicit administrator action to enable office-network (LAN) access. Takes effect after restart."""
    if body.lan_enabled and not body.confirm:
        raise HTTPException(422, "Confirm that this server is on a private office network and not exposed to the internet")
    s = get_settings()
    s.file.lan_enabled = body.lan_enabled
    if body.port:
        if not 1024 <= body.port <= 65535:
            raise HTTPException(422, "Port must be 1024-65535")
        s.file.port = body.port
    s.save()
    audit(db, p.id, "settings.network", "settings", None, f"LAN access {'enabled' if body.lan_enabled else 'disabled'} port {s.file.port}",
          ip=client_ip(request))
    db.commit()
    return {"ok": True, "restart_required": True,
            "urls": [f"{'https' if s.secure_cookies else 'http'}://{a}:{s.file.port}" for a in lan_addresses()] if body.lan_enabled else []}


@router.post("/settings/logo")
async def upload_logo(file: UploadFile = File(...), p: Principal = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    name = (file.filename or "").lower()
    if not name.endswith((".png", ".jpg", ".jpeg", ".webp")):
        raise HTTPException(422, "Logo must be PNG, JPG or WebP")
    data = await file.read(2 * 1024 * 1024 + 1)
    if len(data) > 2 * 1024 * 1024:
        raise HTTPException(413, "Logo must be under 2 MB")
    from PIL import Image

    try:
        Image.open(io.BytesIO(data)).verify()
    except Exception:
        raise HTTPException(422, "Not a valid image")
    s = get_settings()
    dest = s.data_dir / "configuration" / ("logo" + name[name.rfind("."):])
    dest.write_bytes(data)
    brand = dict(all_settings(db)["brand"])
    brand["logo_path"] = dest.name
    set_setting(db, "brand", brand)
    audit(db, p.id, "settings.logo", "settings", None, "Logo updated")
    db.commit()
    return {"ok": True}


@router.get("/branding")
def branding(db: Session = Depends(get_db)):
    """Public, non-sensitive branding for the sign-in page (name, tagline, colours, whether a logo exists)."""
    st = all_settings(db)
    brand = st.get("brand") or {}
    from ..config import EDITION

    return {"company_name": st.get("company_name", ""), "app_name": st.get("app_name", ""), "tagline": st.get("tagline", ""),
            "has_logo": bool(brand.get("logo_path")), "primary": brand.get("primary", ""),
            "edition": bool(EDITION.get("present"))}


@router.get("/branding/logo")
def logo(db: Session = Depends(get_db)):
    brand = all_settings(db)["brand"]
    s = get_settings()
    if brand.get("logo_path"):
        p = s.data_dir / "configuration" / brand["logo_path"]
        if p.exists():
            return Response(p.read_bytes(), media_type={".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml"}.get(p.suffix.lower(), "image/jpeg"),
                            headers={"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'"})
    raise HTTPException(404, "No logo configured")


# ---------------------------------------------------------------- backups
@router.get("/backups")
def list_backups(p: Principal = Depends(require("backup.manage")), db: Session = Depends(get_db)):
    return [row_dict(b) for b in db.execute(select(BackupRecord).order_by(BackupRecord.id.desc()).limit(200)).scalars()]


@router.post("/backups")
def make_backup(request: Request, p: Principal = Depends(require("backup.manage")), db: Session = Depends(get_db)):
    rec = bk.create_backup(db, "manual", p.id)
    audit(db, p.id, "backup.create", "backup", rec.id, f"{rec.path} ({rec.status})", ip=client_ip(request))
    db.commit()
    return row_dict(rec)


@router.post("/backups/{bid}/verify")
def verify_backup(bid: int, p: Principal = Depends(require("backup.manage")), db: Session = Depends(get_db)):
    rec = get_or_404(db, BackupRecord, bid, "Backup")
    ok, msg = bk.verify(rec)
    from ..models import utcnow

    if ok:
        rec.verified_at = utcnow()
    db.commit()
    return {"ok": ok, "message": msg}


@router.get("/backups/{bid}/preview")
def preview_backup(bid: int, p: Principal = Depends(require("backup.manage")), db: Session = Depends(get_db)):
    return bk.preview(get_or_404(db, BackupRecord, bid, "Backup"))


@router.post("/backups/{bid}/test-restore")
def test_restore(bid: int, p: Principal = Depends(require("backup.manage")), db: Session = Depends(get_db)):
    res = bk.test_restore_isolated(get_or_404(db, BackupRecord, bid, "Backup"))
    audit(db, p.id, "backup.test_restore", "backup", bid, res["message"])
    db.commit()
    return res


class RestoreIn(In):
    confirm_text: str


@router.post("/backups/{bid}/restore")
def restore(bid: int, body: RestoreIn, p: Principal = Depends(require("backup.manage")), db: Session = Depends(get_db)):
    if body.confirm_text != "RESTORE":
        raise HTTPException(422, "Type RESTORE to confirm")
    if not p.is_super:
        raise HTTPException(403, "Only a Super Administrator can restore the live database")
    rec = get_or_404(db, BackupRecord, bid, "Backup")
    return bk.restore_live(db, rec, p.id)


# ---------------------------------------------------------------- demo data
@router.get("/demo/status")
def demo_status(p: Principal = Depends(require("demo.manage")), db: Session = Depends(get_db)):
    from ..services.demo import demo_counts, read_credentials
    from ..services.demo_pack import pack_info

    return {"demo_mode": all_settings(db).get("demo_mode"), "counts": demo_counts(db), "credentials": read_credentials(),
            "pack": pack_info()}


class RemoveDemoIn(In):
    confirm_text: str


@router.post("/demo/remove")
def remove_demo(body: RemoveDemoIn, request: Request, p: Principal = Depends(require("demo.manage")), db: Session = Depends(get_db)):
    if body.confirm_text != "REMOVE DEMO DATA":
        raise HTTPException(422, "Type REMOVE DEMO DATA to confirm")
    from ..services.demo import remove_demo_data

    rec = bk.create_backup(db, "pre_demo_removal", p.id)
    db.commit()
    res = remove_demo_data(db, keep_user_id=p.id)
    audit(db, p.id, "demo.remove", "system", None, f"Demo data removed: {res}. Backup {rec.path}", ip=client_ip(request))
    db.commit()
    return {"ok": True, "removed": res, "backup": rec.path}


@router.post("/demo/load")
def load_demo_data(p: Principal = Depends(require("demo.manage")), db: Session = Depends(get_db)):
    from ..services.demo import load_demo

    if all_settings(db).get("demo_mode"):
        raise HTTPException(409, "Demo data is already loaded")
    info = load_demo(db, p.id)
    db.commit()
    return info


# ---------------------------------------------------------------- diagnostics
@router.get("/diagnostics")
def diagnostics(p: Principal = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    s = get_settings()
    from ..services.bootstrap import current_revision, head_revision

    integrity = db.execute(text("PRAGMA integrity_check")).scalar()
    jm = db.execute(text("PRAGMA journal_mode")).scalar()
    roots = [{"name": r.name, "status": r.status, "files": r.file_count} for r in db.execute(select(StorageRoot)).scalars()]
    from ..messaging.hub import hub

    return {"version": APP_VERSION, "python": sys.version.split()[0], "platform": platform.platform(),
            "data_dir": str(s.data_dir), "database": str(s.database_path),
            "db_size_mb": round(s.database_path.stat().st_size / 1e6, 2) if s.database_path.exists() else 0,
            "schema_revision": current_revision(s.database_path), "schema_head": head_revision(),
            "integrity_check": integrity, "journal_mode": jm, "storage_roots": roots,
            "users": db.execute(select(func.count(User.id))).scalar(), "online_users": len(hub.online_user_ids()),
            "bind": f"{s.bind_host}:{s.file.port}", "lan_enabled": s.file.lan_enabled}
