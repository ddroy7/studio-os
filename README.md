# Dialogue Studio OS

Local-first office management system for **Dialogue Studio** (architecture practice, 2/5 Block G Lalmatia, Dhaka 1207, founded 2020). Tagline: *Architecture. People. Projects.*

Version **0.1.1** (pilot) (see [CHANGELOG.md](CHANGELOG.md)).

This README is written so that another developer or AI assistant can understand, install, configure, test and troubleshoot the system **without asking the original developer**. Every statement below was checked against the code in this repository. Items that have not been tested are marked as such.

---

## 1. What it is

A single-server web application that runs on one office computer and is used through a browser:

| Area | What the backend implements |
|---|---|
| People | Employees, departments, designations, user accounts, roles, per-user special permissions, HR-private fields, salary history (separate permission) |
| Projects | Projects with codes, clients, consultants, team members and project roles, phases (from templates), milestones, notes, activity |
| Tasks | Assignment, reassignment history, dependencies, checklist, comments, submit → request revision → approve workflow, recurrence |
| Files | Read-only indexing of administrator-approved folders, folder→project matching (suggestions + admin approval), file permissions with inheritance and deny, previews, downloads, uploaded versions, immutable issued snapshots |
| Documents | Drawing register with revision history, internal file transfers with acknowledgement, external transmittals (PDF + ZIP, manual delivery record — **no email is sent**) |
| Communication | Messenger (direct, group, project, department, task, announcements) over WebSocket; notifications |
| HR operations | Attendance check-in/out, attendance corrections, leave policies/requests/approvals, timesheets and timer, holidays |
| Operations | Clients, consultants/contractors, meetings, site reports and issues, RFIs, materials/BOQ with CSV/XLSX import/export |
| Management | Dashboards, reports (JSON/CSV/XLSX/PDF), approvals inbox, audit log, global search (SQLite FTS5) |
| System | First-run setup wizard, settings and branding, LAN switch, backups (create/verify/isolated test/restore), demo data load/remove, diagnostics |

It is **not** a cloud service. It never sends email, never uploads data anywhere, and never modifies, moves, renames or deletes files in registered project folders.

### Interface (0.1.1)

Monochrome architectural interface with a 25/16/14px type scale, sentence-case labels, and status colour used only for function (always with text and an icon). Sidebar groups: Workspace, Communication, People, Management, System — collapsible, icon-only mode with tooltips, and per-user counters. Personal display density (Comfortable/Compact) under Account → Preferences. Before/after screenshots at 1440×900: [`docs/screenshots/ui-before/`](docs/screenshots/ui-before/) and [`docs/screenshots/ui-after/`](docs/screenshots/ui-after/) (regenerate with `node tests/visual/capture.mjs <folder>` from `frontend/` against a local demo instance).

## 2. Technology stack

| Layer | Technology |
|---|---|
| Backend | Python 3.11+ (CI uses 3.12), FastAPI, Uvicorn, SQLAlchemy 2, Alembic, argon2-cffi, watchdog, openpyxl, fpdf2, Pillow, tzdata (`backend/requirements.txt`) |
| Database | SQLite in WAL mode with foreign keys on; FTS5 virtual table `search_index` |
| Frontend | React 19, React Router 7, TanStack Query 5, Tailwind CSS 4, Vite 8, TypeScript (`frontend/package.json`) |
| Tests | pytest + FastAPI TestClient (backend), Vitest (frontend unit), Playwright (end-to-end, `frontend/tests/e2e/`) |
| Packaging | PyInstaller (one-folder build, two executables), Inno Setup 6 installer, portable ZIP, `SHA256SUMS.txt` |
| CI | GitHub Actions: `.github/workflows/ci.yml` (tests on Linux/Windows/macOS), `release.yml` (Windows build + install test) |

## 3. Repository layout

```
backend/
  app/
    config.py          data-dir resolution, config.json (FileConfig), derived paths
    db.py              SQLite engine (WAL, foreign_keys, busy_timeout)
    main.py            FastAPI app factory: routers, security headers, SPA serving, background services
    server.py          CLI entry: --port --version --migrate-only --backup --status; single-instance lock
    models/            SQLAlchemy models (core, projects, work, files, comms)
    security/          auth.py (sessions, CSRF, rate limit), rbac.py (roles/permissions), passwords.py (Argon2id, policy)
    services/          access (authorization), search (FTS5), filesvc, backup, scheduler, bootstrap (migrate + seed), demo, common
    storage/           paths (safe_join, categories, revisions), scanner, watcher, matcher
    api/               routers: auth, people, projects, tasks, files, documents, chat, hr, ops, overview, system
    messaging/hub.py   in-process WebSocket hub
    reports/           report builder + PDF rendering
  migrations/          Alembic (0001_initial_schema)
  tests/               pytest suite (mandatory scenarios 1–30 + security regressions)
frontend/              React SPA (src/layouts/nav.ts defines the navigation)
scripts/               setup/start/stop/status/backup/test (.sh and .bat), make_demo_storage.py
packaging/             pyinstaller/dsos.spec, launcher/dsos_launcher.py, windows/DialogueStudioOS.iss, build_release.py
demo-storage/          small synthetic project folders used only by demo mode and tests
docs/                  documentation (this set)
```

## 4. Quick start (development, macOS/Linux)

Prerequisites: Python 3.11+, optionally Node.js 20+ (needed only to rebuild the frontend; without it an existing `frontend/dist` is used).

```bash
scripts/setup.sh     # creates .venv, installs backend deps, builds frontend (if npm found), runs migrations
scripts/start.sh     # starts the server in the background, prints status JSON
# open http://127.0.0.1:8780  → first-run setup wizard
scripts/status.sh    # running? which data folder? which URL?
scripts/stop.sh      # graceful stop (SIGTERM)
scripts/backup.sh    # create + verify a database backup
```

`setup.sh` is safe to re-run; it never deletes or resets an existing database. The source-install data folder is `<repo>/.data` (git-ignored) unless `DSOS_DATA_DIR` is set.

Frontend hot-reload development: run the backend (`scripts/start.sh`), then `cd frontend && npm run dev` (Vite on `http://127.0.0.1:5173`, proxies `/api` incl. WebSocket to `DSOS_BACKEND` or `http://127.0.0.1:8780`).

**First-run setup wizard** (shown while the database has no users): choose *demo* or *server* mode, create the Super Administrator (full name, username, password — the human types the password), optionally a backup folder, optional project folders (absolute paths the server can reach) and whether to enable LAN access. See [docs/INSTALLATION.md](docs/INSTALLATION.md).

## 5. Windows installation

**Current release: [v0.1.1 pilot](https://github.com/ddroy7/dialogue-studio-os/releases/tag/v0.1.1)** — [Setup.exe](https://github.com/ddroy7/dialogue-studio-os/releases/download/v0.1.1/DialogueStudioOS-Setup.exe) · [Portable ZIP](https://github.com/ddroy7/dialogue-studio-os/releases/download/v0.1.1/DialogueStudioOS-Portable.zip) · [SHA256SUMS.txt](https://github.com/ddroy7/dialogue-studio-os/releases/download/v0.1.1/SHA256SUMS.txt) (private repository: sign in to GitHub with an account that has access). AI assistants installing for the office follow [docs/AI-INSTALLATION-GUIDE.md](docs/AI-INSTALLATION-GUIDE.md); a copy-paste prompt for ChatGPT is in [docs/CHATGPT-INSTALL-PROMPT.md](docs/CHATGPT-INSTALL-PROMPT.md).

Two release artifacts are produced by `release.yml`: `DialogueStudioOS-Setup.exe` (installer) and `DialogueStudioOS-Portable.zip`, plus `SHA256SUMS.txt`. Builds are **not code-signed**; Windows SmartScreen may show "Windows protected your PC". Verify the SHA-256 checksum instead of disabling any protection. Uninstalling keeps all data. Full instructions: [docs/WINDOWS-INSTALLATION.md](docs/WINDOWS-INSTALLATION.md). Source install on Windows: `scripts\setup.bat`, `scripts\start.bat`.

## 6. Data locations

The data directory is resolved in this order (`backend/app/config.py`):

1. `DSOS_DATA_DIR` environment variable
2. Packaged build with `portable.flag` next to the executable → `<exe folder>\data`
3. Packaged build on Windows → `%PROGRAMDATA%\DialogueStudioOS` (normally `C:\ProgramData\DialogueStudioOS`)
4. Packaged build elsewhere → `~/.local/share/DialogueStudioOS`
5. Running from source → `<repo>/.data`

Inside it:

| Path | Content |
|---|---|
| `database/dsos.sqlite3` (+ `-wal`, `-shm`) | The database (unless `database_path` is set in config) |
| `configuration/config.json` | Server configuration (see below) |
| `configuration/demo-credentials.json` | Demo account passwords (only while demo data is loaded) |
| `configuration/logo.*` | Uploaded office logo |
| `uploads/` | Uploaded file versions (`uploads/versions/<file id>/`), HR documents (`uploads/hr/<employee id>/`) |
| `issued-documents/<year>/<random>/` | Immutable issued snapshots (copied files, marked read-only) |
| `backups/` | Database backups (unless `backup_dir` is set) |
| `logs/dsos.log` | Rotating application log (5 MB × 5); `logs/server.out` when started by `start.sh` |
| `tmp/` | Temporary folders for isolated restore tests |
| `demo-storage/` | Copy of the demo project folders (demo mode only; removed with demo data) |
| `server.lock`, `server.pid` | Single-instance lock and PID of the running server |

Registered project folders stay where they are; only their index lives in the database.

## 7. Configuration

Real configuration lives in `<data>/configuration/config.json`, created with defaults on first start:

| Key | Default | Effect |
|---|---|---|
| `port` | `8780` | HTTP(S) port (overridden by `--port`) |
| `lan_enabled` | `false` | `false` → bind `127.0.0.1`; `true` → bind `0.0.0.0`. Changed by the setup wizard or *Settings → Network* (needs restart) |
| `database_path` | `""` | Empty → `<data>/database/dsos.sqlite3` |
| `backup_dir` | `""` | Empty → `<data>/backups` |
| `session_hours` | `12` | Session lifetime and cookie max-age |
| `max_upload_mb` | `512` | Upload limit for file versions and HR documents |
| `tls_cert`, `tls_key` | `""` | Both set → Uvicorn serves HTTPS and cookies get `Secure` |
| `host`, `secret_key` | — | Present in the file but **not used** by the current code |

Office settings (company name, tagline, brand colours, timezone `Asia/Dhaka`, currency `BDT`, code formats, work hours, weekly holidays, backup schedule, etc.) are stored in the database table `application_settings` and edited in the web UI (*Settings*). The only environment variable is `DSOS_DATA_DIR` (see [.env.example](.env.example)); there are no secrets in environment variables.

## 8. Running tests

```bash
scripts/test.sh                      # backend pytest + frontend typecheck + vitest
# or individually
cd backend && ../.venv/bin/python -m pip install -r requirements-dev.txt && ../.venv/bin/python -m pytest -q
cd frontend && npm run typecheck && npm test
```

Every backend test builds its own temporary data folder and a copy of `demo-storage/`; real office data is never touched. Test files: `test_workflow.py` (scenarios 1–22 and 30, in order), `test_system.py` (scenarios 23–29 plus security regressions), `test_demo.py`.

End-to-end (Chromium, Playwright): `cd frontend && npx playwright install chromium && npm run e2e`. The config starts its own server on port 8791 with a brand-new temporary data folder (`frontend/tests/e2e/office.spec.ts`: setup wizard, employee creation, forced password change, sign-out, wrong password).

Results of the latest run are recorded in [docs/TEST-REPORT.md](docs/TEST-REPORT.md).

## 9. Common problems

| Symptom | Cause / fix |
|---|---|
| `Another Dialogue Studio OS server is already using this data folder` (exit 3) | A server already holds `<data>/server.lock`. Use `scripts/status.sh` / the launcher; stop it first. |
| `scripts/start.sh` says "Server did not start" | Read `<data>/logs/server.out` and `<data>/logs/dsos.log`. Typical: port 8780 in use (start with `--port`), missing dependencies (re-run `setup.sh`). |
| Browser shows JSON "Frontend build not found" | `frontend/dist` is missing. Run `cd frontend && npm ci && npm run build` (Node 20+). |
| Status reports "not running" although HTTPS is configured | `--status` always probes `http://127.0.0.1:<port>/api/health`, so it cannot see a TLS-only server. Check the browser instead. (Known limitation.) |
| A project folder cannot be added | The path must be absolute (or UNC `\\SERVER\Share\...`), reachable by the account running the server, and must not overlap an existing storage location. |
| Storage shows *disconnected* | The drive/share is unreachable. Records are kept; reconnect and run a scan. |
| Other PCs cannot connect | LAN is off by default. Enable in *Settings → Network*, restart, allow the port on the Windows **Private** firewall profile. See [docs/LAN-DEPLOYMENT.md](docs/LAN-DEPLOYMENT.md) (not tested in a real office). |
| "Password change required" (403) | The account has a temporary password; sign in and change it on the Account page. |
| "Too many login attempts" / "Account temporarily locked" | 8 failures per 5 min per IP or username → wait; 10 consecutive failures lock the account for 15 min. An administrator password reset clears the lock. |
| PDF shows `?` instead of Bangla text | No Unicode font is bundled (`brand/fonts/NotoSans-*.ttf` absent); PDFs fall back to Latin-1 Helvetica. |

More: [docs/ADMIN-GUIDE.md](docs/ADMIN-GUIDE.md), [docs/BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md).

## 10. Safety rules for AI assistants working on this installation

1. **Never ask for, receive or type passwords in chat.** The human types passwords directly into the setup wizard, login screen or password fields. Temporary passwords shown by the app go to the human, not into chat logs.
2. **Never upload confidential files, database contents, backups, logs or `demo-credentials.json` to any external service** (including AI services, paste sites, issue trackers).
3. **Never delete, move, rename or edit office project files.** The application itself is read-only on registered folders; do not work around that.
4. **Never reset, delete, overwrite or restore the database without explicit authorization** from the office administrator for that specific action. Make and verify a backup first.
5. **Only register folders the administrator explicitly approves**, path by path.
6. Enable LAN access only with explicit administrator approval; never port-forward the app to the internet.
7. Report honestly what was and was not tested. Follow [docs/AI-INSTALLATION-GUIDE.md](docs/AI-INSTALLATION-GUIDE.md).

## 11. Documentation index

| Document | Purpose |
|---|---|
| [docs/PROJECT.md](docs/PROJECT.md) | Scope, modules, design principles |
| [docs/INSTALLATION.md](docs/INSTALLATION.md) | Source install (all platforms), setup wizard |
| [docs/WINDOWS-INSTALLATION.md](docs/WINDOWS-INSTALLATION.md) | Installer vs portable, SmartScreen, uninstall |
| [docs/AI-INSTALLATION-GUIDE.md](docs/AI-INSTALLATION-GUIDE.md) | Checklist for an AI assistant installing for the office |
| [docs/ADMIN-GUIDE.md](docs/ADMIN-GUIDE.md) / [docs/EMPLOYEE-GUIDE.md](docs/EMPLOYEE-GUIDE.md) | Day-to-day use |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) / [docs/DATABASE-SCHEMA.md](docs/DATABASE-SCHEMA.md) | Internals |
| [docs/FILE-MANAGEMENT.md](docs/FILE-MANAGEMENT.md) / [docs/PERMISSIONS.md](docs/PERMISSIONS.md) / [docs/SECURITY.md](docs/SECURITY.md) | Files, access control, security |
| [docs/LAN-DEPLOYMENT.md](docs/LAN-DEPLOYMENT.md) / [docs/BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md) | Operations |
| [docs/BRAND-GUIDELINES.md](docs/BRAND-GUIDELINES.md) / [docs/LICENSE-DECISION.md](docs/LICENSE-DECISION.md) / [docs/ROADMAP.md](docs/ROADMAP.md) | Branding status, licensing, open items |

## 12. License

No open-source license has been assigned. All rights reserved pending the owner's decision — see [docs/LICENSE-DECISION.md](docs/LICENSE-DECISION.md).
