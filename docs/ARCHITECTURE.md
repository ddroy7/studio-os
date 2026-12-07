# Architecture

## Components

```
 Browser (React SPA)  ──HTTP(S) /api/*──►  Uvicorn + FastAPI  ──SQLAlchemy──►  SQLite (WAL) + FTS5
        ▲                                   │      │      │
        └──── WebSocket /api/ws ◄── Hub ◄───┘      │      └── reads only ──► Registered storage roots
                                                   │                          (local disks, NAS/UNC)
                                   background threads:
                                   • WatchManager (watchdog + reconcile)
                                   • scan executor (2 workers)
                                   • Scheduler (backups, deadline checks)
```

| Component | Location | Role |
|---|---|---|
| Server entry | `backend/app/server.py` | CLI flags, single-instance lock, PID file, starts Uvicorn on `bind_host:port` (TLS if configured) |
| App factory | `backend/app/main.py` | Logging, lifespan (migrate → seed → start background services), security-header middleware, error handlers, routers, SPA serving |
| Configuration | `backend/app/config.py` | Data-dir resolution, `config.json` (`FileConfig`), derived paths, `bind_host` |
| Database | `backend/app/db.py`, `models/`, `migrations/` | SQLAlchemy 2 models; Alembic migrations; per-connection PRAGMAs |
| Security | `security/auth.py`, `rbac.py`, `passwords.py` | Sessions, CSRF, login rate limiting, permission dependencies; role catalogue; Argon2id |
| Authorization | `services/access.py` | Project visibility/management, task visibility, effective file permissions (`FileAccess`) |
| Storage | `storage/paths.py`, `scanner.py`, `watcher.py`, `matcher.py` | Safe paths, read-only indexing, change monitoring, folder→project suggestions |
| Services | `services/*.py` | Search index, backups, scheduler, bootstrap/seed, demo data, audit/notify/settings helpers, file versions/snapshots |
| API | `api/*.py` | 11 routers under `/api` |
| Messaging | `messaging/hub.py`, `api/chat.py` | In-process WebSocket hub |
| Reports | `reports/builder.py`, `reports/pdf.py` | Permission-filtered report data; PDF via fpdf2 |
| Frontend | `frontend/` | React SPA built to `frontend/dist`, served by the backend |
| Launcher | `packaging/launcher/studioos_launcher.py` | Tk control panel (+ optional tray icon) that drives the server via its CLI |

## Startup sequence

1. `server.main()` resolves settings (creates the data sub-folders and `config.json` if missing).
2. Acquires an **exclusive OS lock** on `<data>/server.lock` (`fcntl.flock` on POSIX, `msvcrt.locking` on Windows). If another process holds it: print a message and exit with code 3. This prevents two servers from writing to the same database.
3. Writes `<data>/server.pid` (removed at exit).
4. `uvicorn.run(create_app(), host=bind_host, port=port, proxy_headers=False, ssl_* if configured)`. `bind_host` is `127.0.0.1` unless `lan_enabled` is true (`0.0.0.0`).
5. FastAPI lifespan: `bootstrap.migrate()` (verified pre-update backup if the schema revision changes, then `alembic upgrade head`) → `seed_reference_data()` (roles, permissions, designations, project templates, leave categories; idempotent; new permissions are added to the Super Administrator) → bind the hub to the event loop → start `watch_manager` and `scheduler`.

## Request flow

```
request ─► security_headers middleware ─► router ─► dependency current_principal / require(...)
           (adds headers to response)               │
                                                    ├─ resolve_session(cookie studioos_session)
                                                    ├─ CSRF check for non-GET/HEAD/OPTIONS
                                                    ├─ must_change_password gate
                                                    └─ permission check (require / require_any)
                                          ─► handler ─► services/access.py checks (project, task, file)
                                          ─► DB changes + audit() + notify() ─► commit ─► hub push
```

* Input models derive from `In` (`extra="forbid"`, whitespace stripped): unknown fields are rejected with 422.
* Validation errors are returned as `{"detail": "...", "errors": [...]}` (422). `UnsafePathError` is mapped to 400.
* Objects a user may not see are reported as **404** (projects, tasks, files, conversations, transfers) to avoid confirming existence; 403 is used when the object is visible but the action is not allowed.

## Authentication, sessions and CSRF

* Login (`POST /api/auth/login`) verifies the Argon2id hash, rehashes if parameters changed, and creates a `sessions` row. The random token (32 bytes, URL-safe) is sent once as cookie `studioos_session` (`HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` when TLS is configured, max-age = `session_hours`); only its **SHA-256** is stored.
* Each session has its own random CSRF token, returned in the login/`/auth/me` payload. The SPA sends it as header `X-CSRF-Token` on every unsafe request; the server compares in constant time.
* Sessions expire after `session_hours` (default 12), can be revoked individually (user), all-but-current (password change), or all (role change, deactivation, admin password reset, admin "revoke sessions").
* `last_seen_at` is updated at most once per minute.
* Accounts with `must_change_password` may only call `/api/auth/me`, `/auth/password`, `/auth/logout`, `/auth/sessions`, `/api/meta`, `/api/notifications` until the password is changed.

Details: [SECURITY.md](SECURITY.md).

## WebSocket hub

* Endpoint `GET /api/ws` (WebSocket). The `Origin` header (if present) must match `Host`, otherwise close code 4403. Authentication uses the session cookie; invalid → close code 4401.
* On connect: `{"type":"hello","user_id":N}`. Client messages: `ping` → `pong`; `subscribe {channel_id}` → allowed only if the user is a row in `chat_members` (else `{"type":"error","code":"forbidden"}`); `typing {channel_id}` → relayed to other members if subscribed.
* Server pushes: `message` (channel id, message id, preview, sender), `message_deleted`, `read` receipts, `pin`, `typing`, `notification`. Pushes are addressed **per user**; for channel events the member list is read from the database at send time. Clients fetch message content through the REST API, which re-checks membership.
* Missed messages after a reconnect are fetched with `GET /api/chat/channels/{id}/messages?after_id=N`.
* The hub is in-process: it works only with a single server process (which the instance lock guarantees). Sync code paths post into the event loop with `run_coroutine_threadsafe`.

## File indexing: scanner, watcher, reconcile

* **Scanner** (`storage/scanner.py`): iterative `os.scandir` walk, never follows symlinks (they are skipped and counted), skips OS/temporary files (`Thumbs.db`, `~$*`, `.dwl`, …) and excluded paths. Diffs the walk against `file_records`: new, modified (size/mtime), renamed/moved (same size + mtime + extension), missing, restored. Hashes files up to `hash_max_mb`. Refreshes folder→project suggestions, re-applies approved mappings, rebuilds the file part of the search index, audits changes, notifies project managers of new files and administrators of disconnection. A per-root lock serialises scans; a 2-thread pool bounds concurrency. Read-only by construction.
* **WatchManager** (`storage/watcher.py`): a `watchdog` observer per root where `monitoring` and `use_watchdog` are on. Events mark the affected folder "dirty"; after a 2-second debounce the smallest covering folders are re-scanned incrementally. Moves across folders scan the common parent so they are detected as one move.
* **Reconcile**: every `scan_interval_minutes` (default 30) each monitored root gets a full reconciliation scan, because filesystem events on SMB/NAS shares are unreliable. Roots added with a UNC path default to `use_watchdog=false` (reconciliation only). The loop also re-syncs observers every ~30 s.

Details: [FILE-MANAGEMENT.md](FILE-MANAGEMENT.md).

## Background scheduler

`services/scheduler.py`, one daemon thread, 60-second tick:

| Job | Frequency | Behaviour |
|---|---|---|
| Daily backup | checked every tick | If `backup.daily_enabled`, setup is complete, the office-time clock has passed `daily_time` (default 02:00) and no backup was made today: create a `scheduled` backup, keep the newest `keep` (default 14) scheduled backups (older files deleted, rows marked `deleted`). Runs only while the server is running; a missed time is caught up on the same day. |
| Deadline checks | every 15 ticks (~15 min) | Overdue tasks → critical notification to assignees and assigner (once per day); tasks due within `deadline_warning_days` → notification to assignees (once per deadline); transfers unacknowledged for 24 h → reminder to each "to" recipient (once per day). |

Notifications are de-duplicated with `(user_id, dedupe_key)`.

## SPA serving

If `frontend/dist/index.html` exists (in the bundle root for packaged builds):

* `/assets/*` is served by `StaticFiles`.
* Any other non-`/api/` path returns the matching file inside `dist` if it exists (path is resolved and must stay inside `dist`), otherwise `index.html` with `Cache-Control: no-cache` (client-side routing).
* `/api/...` paths that match no route return JSON 404.

Without a build, `/` returns a JSON note asking to run `npm run build`. OpenAPI JSON is available at `/api/openapi.json`; Swagger/ReDoc UIs are disabled.

## Security headers (all responses)

`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: same-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, a restrictive `Content-Security-Policy` for everything except `/api/files/*` (file responses set their own), and `Cache-Control: no-store` for `/api/*`. See [SECURITY.md](SECURITY.md).

## Packaging

PyInstaller one-folder build (`packaging/pyinstaller/studioos.spec`) with two executables sharing one folder: `StudioOS-Server` (bundles `frontend/dist`, `backend/migrations`, `alembic.ini`, `demo-storage`, `docs`, optional `brand/`) and `StudioOS` (launcher). In a frozen build `bundle_root()` is the PyInstaller extraction directory; data goes to the data directory described in [../README.md](../README.md#6-data-locations).

## Logging

`<data>/logs/studioos.log`, rotating 5 MB × 5 files, INFO level (logger `studioos`, plus `studioos.scanner`, `studioos.watcher`, `studioos.scheduler`, `studioos.ws`, `studioos.bootstrap`). Uvicorn runs at `warning` level. Logs contain paths and scan statistics, not passwords or message bodies.
