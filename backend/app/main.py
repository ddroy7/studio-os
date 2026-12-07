"""FastAPI application factory: API routers, security headers, bundled frontend, background services."""
from __future__ import annotations

import asyncio
import logging
import re
from contextlib import asynccontextmanager
from html import escape
from logging.handlers import RotatingFileHandler

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import APP_NAME, APP_VERSION, bundle_root, get_settings

log = logging.getLogger("studioos")


def _setup_logging() -> None:
    s = get_settings()
    root = logging.getLogger("studioos")
    if root.handlers:
        return
    root.setLevel(logging.INFO)
    h = RotatingFileHandler(s.logs_dir / "studioos.log", maxBytes=5_000_000, backupCount=5, encoding="utf-8")
    h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    root.addHandler(h)


def create_app(start_background: bool = True) -> FastAPI:
    _setup_logging()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        from .messaging.hub import hub
        from .services.bootstrap import migrate, seed_reference_data

        info = migrate()
        seed_reference_data()
        log.info("database ready %s", info)
        hub.bind_loop(asyncio.get_running_loop())
        if start_background:
            from .services.scheduler import scheduler
            from .storage.watcher import watch_manager

            watch_manager.start()
            scheduler.start()
        yield
        if start_background:
            from .services.scheduler import scheduler
            from .storage.watcher import watch_manager

            watch_manager.stop()
            scheduler.stop()

    app = FastAPI(title=APP_NAME, version=APP_VERSION, lifespan=lifespan, docs_url=None, redoc_url=None,
                  openapi_url="/api/openapi.json")

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        resp = await call_next(request)
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        resp.headers.setdefault("Referrer-Policy", "same-origin")
        resp.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if not request.url.path.startswith("/api/files/"):
            resp.headers.setdefault("Content-Security-Policy",
                                    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
                                    "connect-src 'self' ws: wss:; frame-src 'self'; object-src 'self'; base-uri 'self'; "
                                    "form-action 'self'; frame-ancestors 'self'")
        if request.url.path.startswith("/api/"):
            resp.headers.setdefault("Cache-Control", "no-store")
        return resp

    @app.exception_handler(RequestValidationError)
    async def validation_handler(request: Request, exc: RequestValidationError):
        errs = [{"loc": [str(x) for x in e.get("loc", [])], "msg": e.get("msg", "")} for e in exc.errors()]
        msg = "; ".join(f"{'.'.join(e['loc'][1:]) or 'input'}: {e['msg']}" for e in errs[:4])
        return JSONResponse({"detail": msg or "Invalid input", "errors": errs}, status_code=422)

    from .storage.paths import UnsafePathError

    @app.exception_handler(UnsafePathError)
    async def unsafe_path_handler(request: Request, exc: UnsafePathError):
        # path traversal / escape attempts are a client error, never a server error
        return JSONResponse({"detail": f"Unsafe path: {exc}"}, status_code=400)

    from .api import auth, chat, documents, files, hr, ops, overview, people, projects, system, tasks

    for r in (auth, people, projects, tasks, files, documents, chat, hr, ops, overview, system):
        app.include_router(r.router)

    dist = bundle_root() / "frontend" / "dist"
    if (dist / "index.html").exists():
        if (dist / "assets").is_dir():
            app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def spa(full_path: str):
            if full_path.startswith("api/"):
                return JSONResponse({"detail": "Not found"}, status_code=404)
            candidate = (dist / full_path).resolve()
            if full_path and candidate.is_file() and str(candidate).startswith(str(dist.resolve())):
                return FileResponse(candidate)
            return HTMLResponse(index_html(), headers={"Cache-Control": "no-cache"})

        def index_html() -> str:
            # Show the edition's name (and logo as the tab icon) before any JavaScript runs.
            from .config import EDITION, edition_logo

            html = (dist / "index.html").read_text("utf-8")
            if EDITION.get("present"):
                html = re.sub(r"<title>[^<]*</title>", f"<title>{escape(APP_NAME)}</title>", html, count=1)
                if edition_logo() is not None:
                    html = html.replace('type="image/svg+xml" href="/favicon.svg"', 'href="/api/branding/logo"')
            return html
    else:
        @app.get("/", include_in_schema=False)
        async def no_frontend():
            return JSONResponse({"app": APP_NAME, "version": APP_VERSION,
                                 "note": "Frontend build not found. Run: cd frontend && npm run build"})

    return app
