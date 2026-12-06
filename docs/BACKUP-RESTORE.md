# Backup and restore

## What is (and is not) backed up

| Included in a database backup | **Not** included |
|---|---|
| Everything in the SQLite database: users, employees, HR and salary records, projects, tasks, clients, the file **index** (paths, hashes, permissions, mappings), transfers, transmittals, messages, notifications, settings, audit log, backup catalogue | The architectural project files themselves (registered folders) |
| | `<data>/uploads/` (uploaded versions, HR documents) |
| | `<data>/issued-documents/` (issued snapshots) |
| | `<data>/configuration/` (`config.json`, logo, demo credentials) |

**You also need a file-level backup** (e.g. Windows File History, NAS snapshots, an external drive rotation) of the project folders and of the data folder's `uploads/`, `issued-documents/` and `configuration/`. Without them a restored database still points at files that may no longer exist.

## How database backups are made

`services/backup.py:create_backup()`:

1. Copies the live database with the **SQLite online backup API** — consistent even while the server is running and users are working (WAL mode).
2. Writes `dsos-<kind>-<YYYYmmdd-HHMMSS>-<random>.sqlite3` into the backup folder (`backup_dir` in `config.json`, default `<data>/backups`).
3. Runs `PRAGMA integrity_check` on the copy and computes its SHA-256.
4. Records a `backup_records` row: status `verified` (check ok) or `failed`. On failure, users with `backup.manage` get a critical notification.

| Kind | Created by |
|---|---|
| `manual` | *Backup and Restore → Create backup*, `scripts/backup.sh`/`.bat`, `--backup` CLI, control panel *Back up now* |
| `scheduled` | Daily scheduler (default on, 02:00 office time; only while the server runs); the newest `keep` (default 14) are kept, older scheduled backup **files are deleted** and rows marked `deleted`. Manual and other kinds are never rotated. |
| `pre_restore` | Automatically before a live restore (`pre_demo_removal` is used before *Remove demo data*) |
| `pre_update` | Automatically by the migration step when the schema revision changes (file only, not listed in the UI; name `dsos-pre_update-<rev>-<timestamp>.sqlite3`) |

Settings (*Settings → Backup*): `daily_enabled`, `daily_time` (HH:MM), `keep`.

Recommendation: set `backup_dir` to a different physical disk or a NAS folder, and periodically copy backups off the server PC. Backup files contain confidential data — store them as carefully as the server itself, and never upload them to external services.

## Verify

* **Verify** (`POST /api/backups/{id}/verify`): file exists, SHA-256 still matches the recorded value, `integrity_check` ok.
* **Preview** (`GET /api/backups/{id}/preview`): verification plus row counts of key tables (users, employees, projects, tasks, clients, file records, mappings, messages, attendance, leave, timesheets, file permissions, audit log) and schema version, side by side with the current database.
* **Isolated restore test** (`POST /api/backups/{id}/test-restore`): copies the backup into a temporary folder under `<data>/tmp`, opens it, runs `integrity_check` and counts, then deletes the temporary copy. **The live database is not touched.** Audited.

Do an isolated restore test at least monthly.

## Live restore (replaces the current database)

Requirements: `backup.manage` **and** role Super Administrator; type `RESTORE` to confirm.

What happens (`restore_live()`):

1. Verify the chosen backup (exists, checksum, integrity) and run the isolated restore test. Abort on any failure.
2. Create a `pre_restore` backup of the **current** database. Abort if that fails.
3. Close the database engine and copy the backup over the live database using the SQLite backup API.
4. Write a `restore_log` row and an audit entry in the restored database.

After a live restore:

* **Restart the server** (control panel *Restart*, or stop/start). Background threads and open sessions continue running against the restored data otherwise, and if the backup is from an older schema version the migration only runs at the next start.
* Users whose sessions do not exist in the restored database must sign in again.
* The `pre_restore` backup file is kept on disk and its path is shown in the result and in the `restore_log` message, but its catalogue row was written to the replaced database, so it **does not appear in the backup list** after the restore. Note the path.
* Run a storage scan for each location so the file index matches the current state of the folders.

## Restore without the UI (server stopped)

If the server will not start, an administrator can restore manually — **only with explicit authorization and after copying the current data folder somewhere safe**:

1. Stop the server (control panel / `scripts/stop.sh`). Make sure no `DialogueStudioOS-Server` process is running.
2. Copy the entire current data folder to a safe place.
3. Check the backup (if the `sqlite3` tool is available): `sqlite3 backup.sqlite3 "PRAGMA integrity_check"` should print `ok`; compare `Get-FileHash`/`sha256sum` with the recorded SHA-256 if available.
4. Delete `dsos.sqlite3-wal` and `dsos.sqlite3-shm` from `<data>/database/` **only after** step 2, then copy the backup file to `<data>/database/dsos.sqlite3`.
5. Start the server; migrations run automatically if needed.

## Moving to a new server PC

1. On the old PC: create and verify a backup; stop the server.
2. Copy the whole data folder (database, configuration, uploads, issued-documents, backups) to the new PC's data location (`%ProgramData%\DialogueStudioOS` for the installer).
3. Install the same or newer version on the new PC; start it.
4. In Storage Management, update each location's path if drive letters/UNC names differ, then scan.

## Command line

```bash
scripts/backup.sh                           # macOS/Linux source install
scripts\backup.bat                          # Windows source install
DialogueStudioOS-Server.exe --backup        # packaged
```

Prints `verified: <path> sha256=<hash>` and exits 0, or exits 2 on failure. Safe while the server is running.
