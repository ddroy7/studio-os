# File management

Dialogue Studio OS **indexes** the office's existing project folders. It does not become the storage: drawings, models and documents stay exactly where they are, and the application never modifies, moves, renames or deletes them.

## 1. Approved storage roots only

* Only users with `storage.manage` can register a storage location (`POST /api/storage/roots`), or the Super Administrator via the setup wizard.
* The path must be absolute (e.g. `D:\Projects`, `/Volumes/Studio/Projects`) or UNC (`\\NAS\Projects`), and reachable by the account running the server. Mapped drive letters belong to a Windows user session — prefer UNC paths for a server.
* Locations may not overlap: a new path that equals, contains or is inside an existing root is refused (409).
* The server-side folder picker (`GET /api/storage/browse`) lists **folders only** (no files, hidden folders omitted, max 500 entries) and requires `storage.manage`.
* UNC roots are created with `kind=network` and `use_watchdog=false` (reconciliation scans only).

AI assistants and technicians must register only folders the administrator explicitly approves.

## 2. Read-only indexing

The scanner (`backend/app/storage/scanner.py`) only lists directories, reads `stat()` metadata and reads file contents to compute SHA-256 (files up to `hash_max_mb`, default 64 MB). It records for every file and folder: relative path, name, extension, category, size, created/modified times, discovery/last-seen times, change type, content hash, detected revision and mapped project.

| Category | Extensions |
|---|---|
| cad | dwg, dxf, dgn |
| bim | rvt, rfa, ifc |
| model3d | skp, 3dm, obj, fbx, blend, max |
| document | pdf, docx, doc, xlsx, xls, pptx, ppt, csv, txt, md, rtf |
| graphics | ai, psd, indd, svg |
| image | jpg, jpeg, png, tif, tiff, webp, gif, bmp |
| archive | zip, 7z, rar |
| other | anything else |

Ignored: `.DS_Store`, `Thumbs.db`, `desktop.ini`, `$RECYCLE.BIN`, `System Volume Information`, `@eaDir`, Spotlight/Trash folders, Office lock files (`~$*`), AppleDouble (`._*`), LibreOffice locks (`.~lock*`), `*.tmp`, AutoCAD locks (`*.dwl`, `*.dwl2`), `*.lck`. Administrators can exclude further sub-folders per root.

**Revision detection** from file names: `R02`, `R-2`, `Rev 3`, `rev_A`, `revision B`, `v4` → normalised to `R02`, `A`, etc. Files in the same folder with the same base name and extension are shown as revisions of one document.

**No file contents are indexed for search** — only names and paths.

## 3. Symlinks are not followed

The walk uses `scandir` with `follow_symlinks=False` and skips every symbolic link (counted as skipped). Every on-disk access for preview/download goes through `safe_join()`, which rejects absolute paths, `..`, NUL bytes and any path whose real path (symlinks resolved) is outside the real root. See [SECURITY.md](SECURITY.md#path-traversal-and-symlinks).

## 4. Change detection

| Change | How it is detected | Result |
|---|---|---|
| New | Path not in index | `last_change=new`; project managers of the mapped project get one "New files" notification per scan |
| Modified | Size or mtime differs | `last_change=modified`; hash recomputed |
| Renamed / moved | A missing file and a new file have the same size, mtime and extension | Same record updated: `previous_path` kept, `last_change=renamed` (same folder) or `moved`; history attached to the record (task links, versions, comments, transfers) preserved |
| Missing | Previously active path no longer present | `status=missing`; **record kept** |
| Restored | Missing path appears again | `status=active`, `last_change=restored` |

Limitations: rename detection is heuristic (two identical-size files with the same mtime can be confused); folder-level renames re-create folder records. File-level permission grants are stored by path, so a grant on a single file does not follow it to a new path.

### Monitoring

* **Watchdog** events (local disks) trigger a debounced (2 s) incremental scan of the affected folder.
* **Reconciliation**: every root with monitoring on is fully re-scanned every `scan_interval_minutes` (default 30), because events on SMB/NAS shares are unreliable. Network roots use reconciliation only.
* Manual: *Scan now* (`POST /api/storage/roots/{id}/scan`).

### Missing or disconnected storage

If a root is unreachable at scan time it becomes `disconnected`, the scan job is recorded as `disconnected`, users with `storage.manage` receive a critical notification (once per day per root), and an audit entry is written. **No index records are deleted.** Previews/downloads return 503 "Storage location is disconnected"; a file that is missing returns 410. When the location is back, the next scan sets it `online` and restores records.

Missing files are hidden from the File Explorer listings, search and tree (the API does not list them; the scan job statistics and audit log record how many went missing).

## 5. Folder → project matching

After each scan, `storage/matcher.py` proposes a project for each **top-level folder** of the root, and for each folder inside a top-level **year folder** (e.g. `2025/Some_Project`). Archived projects are not suggested.

| Rule | Confidence |
|---|---|
| Project code (≥5 alphanumerics) appears in the folder name | 0.98 |
| Exact normalised project name (years and separators ignored) | 0.95 |
| Exact project alias | 0.92 |
| All words of the project name appear in the folder name | 0.85 |
| Alias (≥4 chars) appears in the folder name | 0.82 |
| Text similarity ≥ 60 % | similarity × 0.85 |

The best rule wins; the reason is stored as a plain-English explanation (e.g. "Exact match with project alias 'Cozy Bean'", with "(inside '2025')" for year folders). Status becomes `suggested` if confidence ≥ 0.5, else `pending`. The mapping list also warns when the suggested project is already mapped to another folder.

**Suggestions never take effect on their own.** An administrator (`storage.manage`) must:

* **Approve** (optionally choosing a different project) → all files under that folder get `project_id`; the longest approved prefix wins for nested mappings.
* **Reject** → no project; future scans leave it alone.
* **Exclude** → the folder is added to the root's excluded paths and no longer indexed.
* **Reset** → back to pending and re-suggested.
* **Manual mapping** → map any indexed folder to any project.

Every decision is stored in `mapping_history` and the audit log.

## 6. File permissions

Actions: `view`, `preview`, `download`, `upload`, `revise`, `share`, `approve`, `manage` (`manage` implies all).

### Sources of access (in `services/access.py` → `FileAccess.actions_for`)

1. **`files.admin`** permission → all actions on all files.
2. **Grants** (`file_permissions`, effect `allow`) on the file itself or on any ancestor folder (including `""`, the whole root). Folder grants are **inherited** by everything below; a grant created on a single file applies to that path only. Principals:
   * `user` — one user
   * `project_team` — every member (and the manager) of a project
   * `project_role` — members of a project with a given project role (e.g. architects of project X)
   * `department` — employees of a department
   * `role` — everyone with a global role (e.g. `employee`)
3. **Project manager**: the manager of the project a file is mapped to gets all actions on it.
4. **Task attachment**: active assignees of a task that is not completed/cancelled get `view`, `preview`, `download`, `revise` on files attached to it (if the attachment `grants_access`); the task's reviewer gets the same on that task's attachments.
5. Any allowed action implies `view`.

### Deny overrides

`deny` rows are collected the same way. Denied actions are removed from the result **after** all allows, including project-manager and task-attachment access. A deny of `view` removes **all** access. Example (demo seed): deny `view` on `DEMO_Residential_Project/00_Administration` for role `employee` hides that folder from employees even if a team grant covers the parent. `files.admin` is not subject to denies.

### Behaviour visible to users

* Files without `view` are reported as 404 ("File not found") — existence is not revealed. With `view` but lacking the action: 403.
* File Explorer shows only permitted files plus the folders needed to reach them; roots without any permitted file are hidden.
* Managing permissions (`/api/files/permissions/*`) requires `manage` on that path (or `files.admin`); the list shows inherited grants. Granting to a user notifies them. All grants/revokes are audited.
* **Access requests**: a user who can see a file reference (including a transfer attachment they cannot open) can request access; the project manager and `files.admin` holders are notified; approving creates a `user` grant for the requested actions.

## 7. Task-attachment access

Attaching a file to a task requires the attacher to have `share` or `manage` on it (audited as "grants assignee access"). Access ends automatically when the task is completed/cancelled or the person is unassigned. A deny still wins.

## 8. Uploaded versions (application storage)

Users with `upload` or `revise` on a file can upload a new version (`POST /api/files/{id}/versions`). The upload is streamed to `<data>/uploads/versions/<file id>/<random>_<name>`, size-limited by `max_upload_mb` (default 512 MB, 413 if exceeded), hashed with SHA-256 and recorded as a `file_versions` row (`kind=upload`). **The original folder is not touched.** Task submissions can reference such an uploaded version. Downloads of versions go through the same `download` permission check.

## 9. Recorded source states and approval

* Submitting a file for a task, approving a file (`approve` action) or moving a drawing to *under review/approved* records the current state of the original file as a `file_versions` row with `kind=source` (SHA-256, size, mtime — no copy).
* Task approval re-hashes the file and **refuses** (409) if it changed since submission.

## 10. Issued snapshots (immutable)

Formal issue makes a copy:

| Trigger | Snapshot |
|---|---|
| Transmittal approved | every listed file |
| Drawing set to *issued* | the drawing's file |
| File transfer with purpose *for construction* or *final delivery* | every attached file |

`make_snapshot()` copies the source into `<data>/issued-documents/<year>/<random>/<name>` with `shutil.copy2`, sets it read-only (`chmod 0444`, best effort), and stores SHA-256 and size in `file_versions` (`kind=snapshot`, `immutable=1`). The file-mode flag is a marker only; real immutability relies on folder permissions/backups of the data folder. The application exposes no API to modify or delete snapshots.

## 11. Internal file transfers

* Sender must have `download` or `share` on every file.
* Recipients (to/cc) must be active users. If any recipient lacks `download`, sending is refused (409, with the list) unless the sender sets `grant_access` **and** has `share` on the file — then a `user` grant (view/preview/download) is created and audited.
* On send, each attachment records name, size, mtime, revision and SHA-256 (source state, or snapshot for formal purposes). Recipients later see "changed since sent" if the file's hash differs.
* Recipients see attachment names even without access and can request access; contents still require permission.
* Acknowledgement (with an optional note passed to the sender and the audit log), read time, archive per recipient; reminders after 24 h; drafts.

## 12. Transmittals (external) — no email is sent

Workflow: draft → submit → approve (`transmittals.approve`, snapshots frozen) → PDF/ZIP export → **record delivery manually** (`delivery_method`: e.g. hand, courier, email sent by staff, USB; free-text confirmation; optional actual delivery date, default now). The ZIP contains the transmittal PDF, the snapshot files and `MANIFEST.csv` (file, revision, sha256). The system has no SMTP or email integration.

The ZIP export is available after approval. Users without `transmittals.approve` must hold download rights on every included file.

## 13. Drawing register

Drawings are registered per project (unique number), linked to a file, and moved through `wip → shared → under_review → approved → issued` (also `superseded`, `archived`). Approve/issue/supersede require project approval rights; the preparer cannot approve their own drawing (except Super Administrator). Every change appends a `drawing_revisions` row (with file version and SHA-256 where applicable). A naming suggestion is available (`{project}-{discipline}-{number}-R{rev:02d}`); **existing filenames are never renamed**.

## Removing a storage location

`DELETE /api/storage/roots/{id}` removes the root's index (file records, mappings, permissions) from the database. It is **refused (409)** when any task attachment, transfer attachment, message attachment, file version or comment refers to a file in that root, so history is never silently lost; turn *monitoring off* instead. Files on disk are never deleted.

## Demo storage

`demo-storage/Projects` contains small, legitimate synthetic files (PDFs generated by fpdf2, PNGs by Pillow, an XLSX by openpyxl, tiny text-format DXF and IFC files; no faked proprietary formats), regenerated by `scripts/make_demo_storage.py`. Demo mode copies it to `<data>/demo-storage` and registers that copy, so the repository copy is never indexed directly; removing demo data deletes only that application-owned copy.
