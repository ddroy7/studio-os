# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] — 2026-12-06

Initial release.

### Added

- **Core platform**: FastAPI backend serving a React SPA from one process; SQLite (WAL, foreign keys) with Alembic migration `0001`; data folder outside the source tree (`DSOS_DATA_DIR`, `%ProgramData%\DialogueStudioOS`, portable mode, `<repo>/.data` for source installs); `config.json` for server settings.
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
