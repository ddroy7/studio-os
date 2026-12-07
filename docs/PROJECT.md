# Project overview

## Purpose

Studio OS is an office management system for architecture, interior and construction practices. This repository is a neutral template; each office sets its own name and branding (see [BRANDING.md](BRANDING.md)). It brings people, projects, tasks, project files, document issue and internal communication into one application that runs on a single office computer.

## Design principles (as implemented)

| Principle | How the code enforces it |
|---|---|
| Local-first | One Python process serves the API and the built frontend from the office PC. Data lives in a local SQLite database. No cloud services, no telemetry, no email. |
| Localhost by default | `lan_enabled=false` → server binds `127.0.0.1`. LAN binding (`0.0.0.0`) only after an explicit administrator action and a restart. |
| Office files are never modified | The scanner only reads directory entries and hashes files. No code path writes, renames, moves or deletes inside a registered storage root. Uploaded versions and issued snapshots are stored in the application's own data folder. |
| Administrator approval | Storage roots are registered by users with `storage.manage`. Folder→project matches are only *suggestions* until approved. |
| Least privilege | Role permissions plus per-user grants; file access computed per file with inheritance and deny-overrides; project visibility limited to membership unless `projects.view_all`. |
| Privacy | HR-private fields and salary are separate permissions; there is no administrator endpoint for reading other people's conversations; file access logging covers only explicit actions (preview/download). No keystroke, screen or location monitoring. |
| Reversible demo | Demo rows carry `is_demo=1` and are removed in one step (after an automatic backup). |

## Modules

Navigation (from `frontend/src/layouts/nav.ts`; items with a permission are hidden from users without it):

| Section | Item | Route | Shown to | Backend |
|---|---|---|---|---|
| Workspace | Dashboard | `/` | everyone | `/api/dashboard/me`, `/api/dashboard/admin` (needs `reports.view`) |
| | My Tasks | `/my-tasks` | everyone | `/api/tasks/my`, `/api/tasks/*` |
| | Projects | `/projects` | everyone | `/api/projects/*` |
| | Calendar | `/calendar` | everyone | `/api/calendar`, `/api/meetings` |
| | File Explorer | `/files` | everyone (sees only permitted files) | `/api/files/*` |
| | File Transfers | `/transfers` | everyone | `/api/transfers/*` |
| | Messenger | `/messenger` | everyone | `/api/chat/*`, WebSocket `/api/ws` |
| People | Employees | `/employees` | everyone (private fields filtered) | `/api/employees/*` |
| | Attendance | `/attendance` | everyone | `/api/attendance/*` |
| | Timesheets | `/timesheets` | everyone | `/api/timesheets/*` |
| | Leave | `/leave` | everyone | `/api/leave/*` |
| | Clients | `/clients` | `clients.view` | `/api/clients/*` |
| | Consultants & Contractors | `/consultants` | everyone (edit needs `consultants.manage`) | `/api/consultants/*` |
| Management | Reports | `/reports` | everyone (each report has its own permission) | `/api/reports/*` |
| | Approvals | `/approvals` | everyone (shows only what the user may approve) | `/api/approvals` |
| | Activity Log | `/activity` | `audit.view` | `/api/audit` |
| System | User Management | `/users` | `users.manage` or `employees.manage` | `/api/users/*` |
| | Storage Management | `/storage` | `storage.manage` | `/api/storage/*` |
| | Backup and Restore | `/backup` | `backup.manage` | `/api/backups/*` |
| | Settings | `/settings` | `settings.manage` | `/api/settings/*`, `/api/demo/*`, `/api/diagnostics` |

Inside a project (`/projects/:id`) the workspace exposes team, phases (from the *Standard*, *Interior*, *Renovation* or *Competition* template), milestones, notes, activity, tasks, files (approved folder mappings), drawings, transmittals, meetings, site reports/issues, RFIs and materials/BOQ.

The frontend pages are being completed in parallel with this documentation; module descriptions here are based on the backend API, which is the source of truth for behaviour and authorization.

## Workflows supported end-to-end by the API (and covered by tests)

1. Administrator creates employee + account (temporary password, forced change on first sign-in).
2. Administrator creates a project and assigns the team.
3. Administrator registers a project folder; the scanner indexes it and suggests folder→project matches; the administrator approves.
4. Project manager assigns a task and attaches files (attachment grants assignees view/preview/download/revise).
5. Employee sees only authorized files, downloads, submits a file for review; reviewer requests revision; employee resubmits; reviewer approves the exact submitted version (approval is refused if the file changed after submission).
6. Transmittal is drafted, approved (immutable SHA-256 snapshots frozen), exported as PDF/ZIP, and delivery is recorded manually.
7. Internal file transfer with recipient access check and acknowledgement.
8. Real-time messaging between two sessions; non-members cannot subscribe.
9. Leave request/approval; timesheet submission/approval.
10. Backup, verification and isolated restore test; data survives restart; source files are byte-identical after all of the above.

## Data origin of demo content

Demo mode seeds three projects marked `data_origin='public_verified'` with their public source URL (only facts present on the public pages are used; the competition entry explicitly records that result and contract status are unknown) and otherwise **fictional** people, clients and workflows named "Demo …". No real employees, clients or financials are included.

## Out of scope / not implemented

See [ROADMAP.md](ROADMAP.md). Notably: no email/SMTP, no code signing, no Windows service mode, no OCR or file-content search, no mobile app, LAN use not tested in a real office.
