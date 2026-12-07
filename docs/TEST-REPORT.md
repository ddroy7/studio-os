# Test report — Studio OS

## 0.2.0 (neutral template) — 2026-12-06

| Suite | Passed | Failed |
|---|---:|---:|
| Backend pytest (incl. 5 new template tests: public branding, company name at setup and in settings, cover photo upload/serve/remove and permissions, department workload) | 51 | 0 |
| Frontend type check | ✓ | 0 |
| Frontend unit (Vitest) | 26 | 0 |
| End-to-end (Playwright; setup wizard now requires and shows the company name) | 6 | 0 |

Visual check: 13 screens re-captured at 1440×900 from a fresh demo instance named "Example Studio" (`docs/screenshots/`); no errors on page, no horizontal overflow. Earlier screenshots that showed a specific company were removed.

## 0.1.1 (UI/UX refinement) — 2026-12-06

| Suite | Passed | Failed |
|---|---:|---:|
| Backend pytest (incl. new `/api/nav/counts` scoping test) | 46 | 0 |
| Frontend type check | ✓ | 0 |
| Frontend unit (Vitest; 16 new design-system/navigation tests) | 26 | 0 |
| End-to-end (Playwright; new sidebar/density test) | 6 | 0 |

Visual check: 13 key screens captured as administrator and employee at 1440×900 (screenshots since replaced) and re-captured at 1366×768, 1920×1080 and 2560×1440 — no error screens and no horizontal page overflow at any size. The Windows installer for 0.1.1 is built and install-tested by the same CI workflow as 0.1.0 (GitHub-hosted runner, not an office PC). LAN access was not tested.

## 0.1.0

Run date: 2026-12-06 · Machine: macOS (Apple Silicon), Python 3.14.2, Node 26.14.0, SQLite 3.50.4 (FTS5).
All tests use throwaway data folders and a synthetic copy of `demo-storage/`. No real office files were scanned.

## Summary

| Suite | Command | Passed | Failed | Skipped |
|---|---|---:|---:|---:|
| Backend functional + security (pytest) | `cd backend && python -m pytest` | 45 | 0 | 0 |
| Frontend type check | `cd frontend && npm run typecheck` | ✓ | 0 | — |
| Frontend unit (Vitest) | `cd frontend && npm test` | 10 | 0 | 0 |
| End-to-end in Chromium (Playwright) | `cd frontend && npm run e2e` | 5 | 0 | 0 |
| Packaged server smoke test (PyInstaller, **macOS build**) | `StudioOS-Server --version`, start, `/api/health`, `/api/setup/status`, SPA served | ✓ | 0 | — |

The one pytest warning is a Starlette deprecation notice about `httpx` in its TestClient; it does not affect results.

## Mandatory functional scenarios (specification §41)

| # | Scenario | Test |
|---|---|---|
| 1 | Administrator creates an employee | `test_workflow::test_01` |
| 2 | Administrator creates a project | `test_02` |
| 3 | Administrator assigns employees to the project | `test_03` |
| 4 | Administrator registers a demo storage folder | `test_04` (also rejects relative/unreachable paths and non-admins) |
| 5 | Project folders detected, mappings suggested (confidence + reason) | `test_05` |
| 6 | Administrator confirms a mapping (files linked, history kept) | `test_06` |
| 7 | Task assigned with selected authorized files | `test_07` |
| 8 | Employee sees only authorized projects and files | `test_08` |
| 9 | Employee downloads an authorized file (logged) | `test_09` |
| 10 | Unauthorized file access denied (404, no existence leak) | `test_10` |
| 11 | Employee submits work for review (no self-approval) | `test_11` |
| 12 | Project architect requests a revision | `test_12` |
| 13 | Employee submits a revised file (uploaded version) | `test_13` |
| 14 | Architect approves the correct revision (stale version refused with 409) | `test_14` |
| 15 | Administrator generates a transmittal (snapshots + SHA-256, PDF, ZIP, manual delivery record) | `test_15` |
| 16 | Employee sends a permitted file (unpermitted file / recipient without access refused) | `test_16` |
| 17 | Recipient acknowledges the transfer (third party cannot read it) | `test_17` |
| 18 | Two authenticated sessions exchange real-time messages over WebSocket | `test_18` |
| 19 | Unauthorized user cannot subscribe to a private chat (admin cannot read it via API either) | `test_19` |
| 20 | Employee requests leave (cannot approve own) | `test_20` |
| 21 | Authorized administrator approves leave | `test_21` |
| 22 | Employee submits a timesheet (invalid hours refused; approved) | `test_22` |
| 23 | File watcher detects a newly created file (real Watchdog observer) | `test_system::test_23` |
| 24 | Watcher detects modification and rename (same record kept); reconciliation scan detects offline changes | `test_24`, `test_24b` |
| 25 | Disconnected storage reported; records and projects kept; status recovers | `test_25` |
| 26 | Backup created, verified, restored into an isolated environment; tampering detected; live restore needs typed confirmation | `test_26` |
| 27 | Application restarts without losing data | `test_27` |
| 28 | Search does not reveal unauthorized projects, files or private HR fields | `test_28` |
| 29 | Path traversal and symbolic-link escape attempts fail (API + `safe_join`, symlink swapped in after indexing) | `test_29` |
| 30 | Source project files unchanged (size, mtime and SHA-256 of every file before/after all workflows) | `test_workflow::test_30` |

## Security regression tests

CSRF required for unsafe methods · login rate limit / lockout · temporary password must be changed before any other API use · deactivation revokes sessions and blocks login · employees blocked from admin endpoints and privilege escalation · salary hidden without `salary.view` (including from Administrators) · deny overrides allow · downloads served as attachments with `nosniff` · server binds to 127.0.0.1 by default and LAN needs explicit confirmation · demo data load/remove (random demo passwords, real records untouched) · dashboard never lists unauthorized file names · storage-location removal refused when history depends on it · LAN in the setup wizard requires explicit confirmation.

## Defects found by these tests and fixed

1. Approving a folder mapping did not link files to the project (session autoflush was disabled). Fixed in `app/db.py` and `storage/matcher.py`.
2. Path-traversal input on some endpoints produced HTTP 500 instead of 400. Fixed with a global `UnsafePathError` handler.
3. Temporary/reset passwords were not enforced server-side. Now every API call except password change/me/logout returns 403 until changed.
4. Task submission ignored an uploaded revised version. Fixed: `file_version_id` is honoured and approval checks it.
5. Two backups in the same second could share a file name. Fixed with a random suffix.
6. (Found in documentation review) The admin dashboard listed recent file names without file-permission checks, and transmittal ZIP export did not re-check per-file download rights. Both fixed, the first with a regression test.
7. Removing a storage location could cascade-delete task/transfer/message history. Now refused with 409.

## End-to-end (browser) coverage

First-run setup wizard (server mode, localhost) → admin sees System modules → admin creates employee and sees the one-time temporary password → employee is forced to change it → employee navigation hides admin modules, `/settings` shows "Not available", `/api/users` returns 403 → sign-out ends the session → wrong password shows an error.

## Manual verification performed

- Local launch at `http://127.0.0.1:8780` in demonstration mode. 23 pages captured as an administrator, an employee and a project architect (screenshots since replaced), with no client-side error screens.
- Page agents exercised every endpoint they use with `curl` as Super Admin, Administrator, Project Manager and Employee demo accounts.

## Not tested — stated plainly

- **Windows**: the installer, portable ZIP, tray launcher and `.bat` scripts have **not** been run on Windows by the developer. `.github/workflows/release.yml` builds them and runs a silent-install test on a GitHub-hosted Windows runner. That is automated CI, not an office PC, and it runs only once the repository is pushed to GitHub.
- **LAN access** from another computer was **not** tested. No real office network was available.
- Network shares (UNC / NAS) were not tested; only local folders were.
- No load or performance testing with large real project archives.
- Not every page was clicked through by hand. Rendering was checked through screenshots, and behaviour through API tests and the e2e flows above.
- Email: there is no email integration, so nothing is claimed to be sent.
