# Installation (source install, all platforms)

For the packaged Windows installer see [WINDOWS-INSTALLATION.md](WINDOWS-INSTALLATION.md). For an AI assistant installing on behalf of the office see [AI-INSTALLATION-GUIDE.md](AI-INSTALLATION-GUIDE.md).

## Requirements

| Item | Requirement |
|---|---|
| Python | 3.11 or newer (`scripts/setup.sh` asserts this; CI uses 3.12). SQLite with FTS5 (included in the standard CPython builds). |
| Node.js | 20+ — only to (re)build the frontend. If missing, an existing `frontend/dist` is used. CI uses Node 22. A local copy under `.tools/node` is picked up by the scripts if present. |
| Disk | Database is small; budget space for `backups/` (one full DB copy per backup, 14 scheduled kept by default), uploaded versions and issued snapshots. |
| Network | None required. Runs on `127.0.0.1:8780`. |

## macOS / Linux

```bash
cd studio-os
scripts/setup.sh          # venv, pip install, npm ci + build (if npm found), migrations
scripts/start.sh          # background server; prints status JSON
```

Open `http://127.0.0.1:8780`.

`setup.sh` steps (all idempotent): create `.venv` if missing → `pip install -r backend/requirements.txt` → `npm ci && npm run build` in `frontend/` (if npm is available) → `python -m app.server --migrate-only`. It never deletes or resets an existing database.

Use a different Python: `PYTHON_BIN=python3.12 scripts/setup.sh`.

## Windows (from source)

```bat
scripts\setup.bat
scripts\start.bat
```

`start.bat` opens a minimized console window running the server. `stop.bat` force-terminates the PID in `<data>\server.pid` (`taskkill /F`); prefer stopping when nobody is saving work.

## Choosing the data folder

Default for source installs: `<repo>/.data`. To keep data elsewhere set `STUDIOOS_DATA_DIR` before every script call:

```bash
export STUDIOOS_DATA_DIR=/srv/studioos-data
scripts/start.sh
```

On Windows source installs, the `.bat` scripts (except `stop.bat`) do not set `STUDIOOS_DATA_DIR`; set it in the environment if you need a non-default location, and set it consistently for all scripts.

## Server command line

Run from `backend/` with the venv Python (`../.venv/bin/python -m app.server ...`) or use the packaged `StudioOS-Server.exe`:

| Flag | Effect | Exit code |
|---|---|---|
| *(none)* | Acquire the single-instance lock, run migrations, serve | 0; **3** if another server holds the data folder |
| `--port N` | Override the configured port for this run | |
| `--version` | Print version (e.g. `0.1.1`) | 0 |
| `--migrate-only` | Migrate to the latest schema (verified pre-update backup if the schema changes), seed reference data, exit | 0 |
| `--backup` | Create and verify a database backup, print `status: path sha256=...` | 0 ok/verified, 2 failed |
| `--status` | Print JSON: version, data_dir, port, lan_enabled, running, pid, url | 0 running, 1 not running |

## First-run setup wizard

While the database contains no users, `GET /api/setup/status` reports `needs_setup: true` and the browser shows the wizard. It shows the data folder, database path, backup folder, port and detected LAN addresses, then asks for:

| Field | Notes |
|---|---|
| Install mode | `server` (real office use) or `demo` (loads clearly-labelled demonstration data and demo folders) |
| Super Administrator | Full name, username (≥3 characters; letters, digits, `.` `_` `-`), password — **typed by the human**. Policy: ≥10 characters, not containing the username, not a listed common password, at least two of lowercase/uppercase/digits/symbols. |
| Backup folder | Optional; created if missing. Empty → `<data>/backups`. |
| Project folders | Optional list of absolute paths the **server** can reach. Each becomes a storage root and is scanned immediately. Add only folders the administrator explicitly approves. |
| LAN access | Optional. Off by default. If enabled, a restart is required. Prefer leaving it off and enabling later in *Settings → Network*. |

After completion the Super Administrator is signed in. The wizard can only be completed once (`409` afterwards).

In demo mode the generated demo account passwords are written to `<data>/configuration/demo-credentials.json` (permissions `0600` where supported) and are visible to users with `demo.manage` under *Settings*.

## Upgrading

Replace the code (or run the new installer), then run `--migrate-only` (the installer does this automatically) or simply start the server. If the existing database is at an older schema revision, a backup named `studioos-pre_update-<rev>-<timestamp>.sqlite3` is written to the backup folder and checked with `PRAGMA integrity_check` **before** Alembic upgrades; if the check fails the migration is aborted. As of version 0.1.1 there is still only one schema revision (`0001`), so the upgrade path has not yet been exercised with a real second revision.

## Uninstalling a source install

Stop the server and delete the repository folder. The data folder (`.data` or `STUDIOOS_DATA_DIR`) is separate; delete it only after confirming you have a backup you can restore. Registered project folders are never touched by the application.
