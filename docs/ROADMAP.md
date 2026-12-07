# Roadmap and known gaps

Honest list of what version 0.1.0 does **not** do, checked against the code. Nothing here is promised; priorities are for the office to decide.

## Not implemented

| Area | Gap | Notes |
|---|---|---|
| Email | No SMTP/email integration of any kind | Transmittal delivery is recorded manually; notifications are in-app (plus browser desktop notifications if the user has granted permission and the tab is hidden) |
| Code signing | Windows builds are unsigned; no signing step in `release.yml` | Needs a code-signing certificate and a CI step |
| LAN | Not tested in a real office network | See [LAN-DEPLOYMENT.md](LAN-DEPLOYMENT.md) |
| Windows service | No service mode; autostart uses an all-users Startup shortcut, so the server starts only after someone signs in to Windows | |
| HTTPS | Supported via `tls_cert`/`tls_key`, but no certificate tooling and untested | |
| OCR / content search | No OCR; file contents are not indexed (names and paths only) | |
| Mobile | No mobile app; responsive web UI only | A web manifest exists, no offline/service-worker support |
| Deleting records | No delete for users, employees, projects, tasks, clients, consultants (deactivate/archive instead); no delete for transmittals or transfers | Deliberate for history, but test records cannot be removed (except demo data) |
| Message editing | `edited_at` column exists but there is no edit endpoint | Delete own message is supported |
| Message retention | `message_retention_days` setting is stored but not enforced | |
| Conversation mute/archive | `muted` and `archived` columns exist; no endpoints to set them | |
| MFA / SSO | No two-factor authentication, no LDAP/Active Directory/SSO | |
| Encryption at rest | Database, uploads, snapshots and backups are unencrypted files | |
| File-level backup | Backups cover the database only; project files, uploads and snapshots need a separate backup tool | |
| Off-site backup | No automatic copy to another machine/cloud | Copy backups manually |
| Automatic updates | None (by design, the launcher never downloads updates) | |
| CAD/BIM preview | No preview or thumbnails for DWG/RVT/SKP/IFC etc. | Download / open natively |
| Calendar sync | No iCal/ICS export or external calendar sync | |
| Unicode PDFs | No Unicode font bundled (`brand/fonts/` empty), Bangla text is not rendered in PDFs | Add Noto Sans TTFs |
| Company branding | Set per office in Settings (template ships neutral) | See [BRANDING.md](BRANDING.md) |
| License | No license chosen | See [LICENSE-DECISION.md](LICENSE-DECISION.md) |
| End-to-end UI tests | Playwright covers only sign-in/setup/account flows (5 tests); projects, files, transfers, messaging and backups are covered by backend API tests, not by browser tests | |
| Multi-server | Single server process per data folder (enforced by lock); no clustering/replication | By design |

## Known issues to fix (found while documenting)

| Issue | Location |
|---|---|
| Missing files cannot be listed: `GET /api/files?status=missing` always returns nothing because candidate queries exclude missing records | `backend/app/api/files.py` (`_candidate_files`) |
| After a live restore, the `pre_restore` backup row is lost (written to the replaced DB); restart is required | `backend/app/services/backup.py` (`restore_live`) |
| Pre-update migration backups are not recorded in `backup_records`; the integrity-check connection is not closed | `backend/app/services/bootstrap.py` (`migrate`) |
| `employees.view_all` never enforced | `backend/app/api/people.py` (`list_employees`) |
| `config.json` keys `host` and `secret_key` unused | `backend/app/config.py` |
| PyInstaller spec comment says the server has no console window, but `console=True` | `packaging/pyinstaller/studioos.spec` |
| Windows stop (script, launcher, uninstaller) uses `taskkill /F` (forced) rather than a graceful shutdown | `scripts/stop.bat`, `packaging/launcher/studioos_launcher.py` |
| Installer grants *Users: Modify* on the data folder (all local accounts can read the database) | `packaging/windows/StudioOS.iss` `[Dirs]` |

## Possible next steps (suggested order)

2. Real-office pilot: install on the server PC, enable LAN for 2–3 PCs, record results in `docs/TEST-REPORT.md`.
3. Extend Playwright end-to-end tests to projects, files, transfers, messaging and backups.
4. Bundle Noto Sans (Bengali + Latin) for PDFs.
5. Code signing.
6. Optional SMTP for notifications/transmittal cover emails (opt-in, admin-configured).
7. Windows service mode (server runs without a signed-in user).
8. Restrict data-folder ACLs to administrators + the service account.
