# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Build-time edition branding (`packaging/apply_edition.py`, Release workflow input `edition_b64`): a per-office installer with its own name, icon, wizard images, Program Files / ProgramData folders, AppId, control-panel and tray name, and pre-set company name, tagline, colours and logo. Editions are supplied per build and never committed. See docs/BRANDING.md.
- Demo packs (`backend/app/services/demo_pack.py`): office-specific demonstration data (projects with photos and source links, departments, sample people, tasks, files and messages) supplied as a plain-data `demo-pack` folder next to the installer or in the data folder. Demo mode loads it instead of the built-in fictional demo; the setup wizard pre-selects demonstration mode and the banner shows the pack's note. Removal deletes everything it created. See docs/BRANDING.md.

## [0.2.0] — 2026-12-06

Neutral template. The repository no longer names any company; each office ("company edition") sets its identity in the app.

### Changed
- Product renamed to **Studio OS** everywhere (code, installer, data folder `StudioOS`, environment variables `STUDIOOS_*`, launcher and packaging file names).
- Neutral defaults: company name "Your Studio", tagline "People. Projects. Files.", project codes `PRJ-{year}-{seq:03d}`.
- Demo data is entirely fictional (DEMO Riverside Library, DEMO Cafe Interior, DEMO Housing Competition Entry, DEMO Residential Project, DEMO Office Interior Fit-out); no real projects or sources.
- Sign-in page, setup wizard and sidebar show the configured company name, tagline and logo (two-letter mark from the company name when no logo is uploaded).
- `docs/BRAND-GUIDELINES.md` replaced by [docs/BRANDING.md](docs/BRANDING.md) (how to brand a company edition).

### Added
- First-run setup asks for the company or studio name.
- Public `GET /api/branding` (company name, application name, tagline, whether a logo exists) for the sign-in page.
- Project cover photos: upload / replace / remove on the project page (project managers and administrators); images are re-encoded to JPEG, max 1600 px, metadata dropped; shown in the project header, Projects grid and dashboard project list.
- Administrator dashboard: **Department workload** panel (open tasks, due soon, overdue and planned load per department; planning aid, not a performance measure).

### Fixed
- Sidebar Approvals counter counted each timesheet entry; it now counts people, matching the Approvals page.

### Upgrade note
- Installations made with the 0.1.x pilot used a different data folder name and `DSOS_*` variables; 0.2.0 uses `StudioOS` and `STUDIOOS_*`. To keep an existing pilot installation's data, point `STUDIOOS_DATA_DIR` at the old folder or move the folder before upgrading.

## [0.1.1] — 2026-12-06

Pilot UI/UX refinement. No database schema change; no change to permissions or approval rules. 0.1.0 remains available unchanged.

### Changed — design system
- Typography scale: page titles 25px, section headings 16px, dashboard numbers 30px, body, inputs and sidebar 14px, tables 13.5px, secondary text 12.5px. Sentence case replaces most ALL-CAPS headings, table headers and form labels.
- Spacing scale 4/8/12/16/24/32px; buttons and inputs are 36px high (32px only for inline row actions).
- Functional status colours only (red = overdue/blocked/failed, amber = waiting/review, green = approved/done, gray = inactive), always paired with a text label and an icon; tinted badge backgrounds in light and dark themes.
- Display density preference (Comfortable / Compact) under Account → Preferences, remembered on each computer.
- Tables: sticky headers, sort indicators with `aria-sort`, right-aligned numbers, row hover, keyboard-openable rows, "n of m" filter count.
- Forms: required and optional markers, inline validation messages, searchable dropdown (`SearchSelect`), buttons with loading state that block double submission.
- Accessibility: skip-to-content link, visible focus rings, tooltips and accessible names on all icon-only buttons, dialogs with focus trap and focus return, keyboard navigation for tabs.

### Changed — navigation
- Sidebar regrouped into Workspace, Communication, People, Management and System; each section collapsible with the state remembered; icon-only mode with tooltips; counters for open tasks, approvals waiting for you, transfers to acknowledge and unread messages.

### Changed — pages
- **Dashboards**: administrator "Office overview" with clickable stat cards linked to the records they count, progress bars with values and a "Past target" flag, planning-only workload bars (over/near capacity in words), an attendance-today summary, and an optional Customize menu (show/hide and reorder sections, stored per browser). The employee dashboard hides empty sections behind a single "All clear" line.
- **Calendar**: Month, Week and Agenda views (remembered), today highlighted, every event clickable, event types shown with icon and label.
- **Projects**: table view by default with a remembered Table/Grid switch; grid cards use a neutral placeholder (no project images are shown because the backend does not serve cover images yet). The project workspace's 14 tabs are grouped into Overview, Team, Tasks, Schedule, Documents, Site, Operations and Communications; old `?tab=` links still work.
- **Timeline**: Day/Week/Month zoom, sticky task column and header, today line, milestone diamonds, grouping by phase (only where phases have data) or status, status shown by pattern + icon + label, bars link to the task.
- **Tasks**: clear status hierarchy and overdue marking; Kanban board shows only the transitions the API allows the user (no drag-and-drop, no path that skips review).
- **Approvals**: tabs with counts per type, per-group empty states, row-level loading.
- **Forms** (employee, client, consultant, settings, task): sections, required/optional markers, inline validation, searchable pickers, double-submit protection.
- **File Explorer**: resizable folder tree, breadcrumbs, file-type icons (CAD/BIM, 3D, PDF, sheets, images, archives…), list and grid views, right-click / "More actions" menu with non-destructive actions only. Image thumbnails use the existing permission-checked preview endpoint (each preview is recorded in the file's access log); other types show their icon.
- **Messenger**: avatars, unread counts, message grouping, day separators, reply quotes, resizable sidebar, online status only from the live connection.
- Browser `confirm()`/`prompt()` dialogs replaced by accessible dialogs (transfer acknowledgement, message delete, storage exclude).

### Added
- `GET /api/nav/counts`: per-user sidebar counters built from the same permission-scoped queries as the corresponding pages (regression test included).

### Fixed
- `SHA256SUMS.txt` is now written with LF line endings on every OS, so `shasum -c` works on macOS/Linux.
- Dialogs now focus their first field instead of the Close button.
- Base CSS moved into `@layer base` so status border colours and primary-button text are no longer overridden.

### Tests
- 16 new frontend unit tests (status text+icon, required/optional fields, searchable select, double-submit guard, table sort/alignment, dialog focus, navigation groups, density) and a new end-to-end test (sidebar sections, collapse persistence, icon-only names, density). Totals: 46 backend, 26 unit, 6 end-to-end.

## [0.1.0] — 2026-12-06

Initial release.

### Added

- **Core platform**: FastAPI backend serving a React SPA from one process; SQLite (WAL, foreign keys) with Alembic migration `0001`; data folder outside the source tree (`STUDIOOS_DATA_DIR`, `%ProgramData%\StudioOS`, portable mode, `<repo>/.data` for source installs); `config.json` for server settings.
- **Server CLI**: `--port`, `--version`, `--migrate-only`, `--backup`, `--status`; single-instance lock on the data folder; automatic verified pre-update backup before schema migrations.
- **First-run setup wizard**: demo or server mode, Super Administrator creation, backup folder, initial project folders, optional LAN access.
- **Security**: Argon2id password hashing and password policy; server-side sessions with hashed tokens; per-session CSRF tokens; `SameSite=Strict` HttpOnly cookies; login rate limiting and account lockout; forced change of temporary passwords; session listing and revocation; security headers and CSP; localhost-only binding by default, LAN only by explicit administrator action; optional TLS; path-traversal and symlink defences; upload limits; downloads as attachments with `nosniff`; audit log.
- **Roles and permissions**: Super Administrator, Administrator, Project Manager, Employee; 28 permissions; per-user special permissions (HR, salary, finance, storage, files, backup, approvals …); project roles with approval flag.
- **People**: employees, departments, designations, onboarding/offboarding checklists, HR-private fields, HR documents, salary history (separate permission), user management.
- **Projects**: project codes, clients, consultants, team, phases from four templates (standard, interior, renovation, competition), milestones, notes, activity, financial fields behind `finance.view`.
- **Tasks**: assignment and reassignment history, dependencies, checklists, comments, recurrence, submit → revision → approve workflow tied to exact file versions, bulk assignment.
- **File management**: read-only indexing of approved storage roots, watchdog monitoring plus periodic reconciliation, rename/move/missing/restored detection, disconnected-storage handling, folder→project suggestions with confidence and explanation requiring administrator approval, revision detection from filenames, duplicates report, file permissions with inheritance and deny-overrides, task-attachment access, access requests, previews for safe formats, uploaded versions in application storage, immutable issued snapshots with SHA-256.
- **Documents**: drawing register with append-only revision history; internal file transfers with access checks, acknowledgement and reminders; external transmittals with approval, PDF and ZIP (with SHA-256 manifest) and manual delivery recording (no email).
- **Messenger**: direct, group, project, department, task and announcement channels over WebSocket with membership-checked subscriptions, read receipts, mentions, pins, typing indicator, missed-message retrieval; no administrator access to private conversations.
- **HR operations**: attendance check-in/out and corrections, holidays, configurable leave policies (no statutory defaults), leave requests and approvals, timesheets with timer and weekly submission/approval.
- **Operations**: clients and interactions, consultants/contractors, meetings with action-to-task, site reports and issues (issue-to-task), RFIs, materials/BOQ with supplier quotations and CSV/XLSX import/export.
- **Management**: personal and admin dashboards, workload, calendar, approvals inbox, 14 permission-filtered reports (JSON/CSV/XLSX/PDF), global FTS5 search with per-result authorization, notifications with preferences and de-duplication.
- **Backups**: consistent online backups with integrity check and SHA-256, daily schedule with rotation, verify, preview, isolated restore test, live restore (Super Administrator) with automatic pre-restore backup.
- **Demo mode**: clearly-labelled demo data (three public-record projects with sources, otherwise fictional "Demo …" records), synthetic demo folders, random demo passwords, one-step removal with prior backup.
- **Packaging**: PyInstaller build (server + control-panel launcher with optional tray icon), Inno Setup installer (data preserved on uninstall, optional Startup shortcut, optional Private-profile firewall rule), portable ZIP, `SHA256SUMS.txt`.
- **CI**: backend tests on Linux, Windows and macOS; frontend typecheck, unit tests and build; Windows release build with automated install/health/uninstall test on a GitHub-hosted runner.
- **Tests**: pytest suite covering the 30 mandatory functional and security scenarios plus security regression tests and demo-data removal; Vitest unit tests; Playwright end-to-end tests for setup, account creation, forced password change and sign-in/out.
- **Documentation**: README and `docs/` set.

### Known limitations

- Builds are not code-signed; LAN use is untested in a real office; official branding is pending verification; no license has been chosen. See `docs/ROADMAP.md`.

[Unreleased]: #
[0.1.0]: #
