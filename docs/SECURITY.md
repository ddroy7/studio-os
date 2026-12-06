# Security

This document describes what the code implements, and what it does not. It has not been reviewed by an external security auditor.

## Threat model in one paragraph

A small office network with trusted-but-not-all-privileged staff. The server holds confidential architectural files (by reference), HR data, salary data, client details and private messages. Main risks: staff seeing data beyond their role, a browser on the LAN being tricked into acting for a signed-in user, path tricks exposing files outside approved folders, malicious uploaded files, accidental exposure to the internet, and data loss. The application is not designed to be exposed to the public internet.

## Passwords

* **Argon2id** via `argon2-cffi` `PasswordHasher()` defaults (RFC 9106 low-memory profile). Hashes are upgraded transparently at login if parameters change.
* **Policy** (`security/passwords.py`): at least 10 characters; must not contain the username; not one of a short list of common passwords; at least two of lowercase / uppercase / digits / symbols.
* **Temporary passwords** (new accounts, admin resets) are random (`Ds-xxxx-xxxx-xxxx` + letter), shown **once** in the API response, and set `must_change_password`. Until changed, every endpoint except `/api/auth/me`, `/auth/password`, `/auth/logout`, `/auth/sessions`, `/api/meta` and `/api/notifications` returns 403 "Password change required".
* Changing a password revokes all of the user's other sessions. Admin reset revokes all sessions and clears a lockout.
* Demo-mode account passwords are random per installation and stored in `<data>/configuration/demo-credentials.json` (mode 0600 where the OS supports it); the file is deleted when demo data is removed.

## Login rate limit and lockout

| Mechanism | Rule | Storage |
|---|---|---|
| Rate limit | Max 8 failed attempts per 5-minute sliding window **per client IP** and **per username** → 429 | In memory (reset on restart) |
| Lockout | 10 consecutive failures → account locked 15 minutes → 429 | `users.failed_logins`, `users.locked_until` |

Failed logins for existing accounts are written to the audit log with the IP. Wrong username and wrong password produce the same message.

## Sessions

* Server-side sessions; cookie `dsos_session` holds a random 256-bit token; the database stores only its SHA-256.
* Cookie flags: `HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` when TLS is configured.
* Lifetime `session_hours` (default 12). Expired, revoked or deactivated-user sessions are rejected.
* Revocation: logout; per-session revoke on the Account page; all other sessions on password change; all sessions on role change, deactivation, admin password reset or "revoke sessions".

## CSRF

Every session has its own random CSRF token, delivered in the JSON body of login and `/api/auth/me`. All non-GET/HEAD/OPTIONS requests must send it as `X-CSRF-Token`; comparison is constant-time. Combined with `SameSite=Strict` cookies. The WebSocket checks that `Origin` (if sent) matches `Host`.

## Security headers

Set on all responses by middleware in `main.py`:

| Header | Value |
|---|---|
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `Referrer-Policy` | `same-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |
| `Content-Security-Policy` (all except `/api/files/*`) | `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-src 'self'; object-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'` |
| `Cache-Control` (`/api/*`) | `no-store` |

No HSTS header is sent (TLS is optional and office-managed).

## Network exposure

* **Localhost by default**: `lan_enabled=false` → bind `127.0.0.1`. The default is covered by a test.
* **LAN only by explicit administrator action**: *Settings → Network* (`settings.manage`) requires `confirm=true` ("private office network, not exposed to the internet"), is audited and takes effect after restart. The setup wizard also offers a LAN checkbox (default off) that requires the same private-network confirmation (`lan_confirmed`).
* **TLS option**: set `tls_cert` and `tls_key` (PEM paths) in `config.json`; Uvicorn serves HTTPS and cookies become `Secure`. No certificate is generated or bundled.
* Never port-forward or publish the server to the internet. See [LAN-DEPLOYMENT.md](LAN-DEPLOYMENT.md).
* Before setup is completed, `POST /api/setup/complete` is unauthenticated (whoever completes it becomes Super Administrator). Complete setup immediately after installation, on the server PC itself, before enabling LAN access.

## Path traversal and symlinks

* `normalize_rel()` rejects NUL bytes, `..` segments and absolute paths (`/…`, `C:…`); backslashes are normalised.
* `safe_join(root, rel)` resolves the **real** path of root and target (symlinks resolved) and requires the target to be inside the real root (case-normalised `commonpath`); different Windows drives are rejected. Violations raise `UnsafePathError` → HTTP 400 (403 in file-serving helpers).
* The scanner never follows or indexes symbolic links.
* Stored-version paths are resolved and must stay inside the data directory.
* The SPA static handler only serves files whose resolved path is inside `frontend/dist`.
* Covered by test scenario 29 (traversal and symlink escape).

## Uploads

| Upload | Limit | Stored as |
|---|---|---|
| File versions | `max_upload_mb` (default 512 MB), streamed, 413 if exceeded | `<data>/uploads/versions/<file id>/<uuid>_<basename>` |
| HR documents (`hr.view_private`) | `max_upload_mb` | `<data>/uploads/hr/<employee id>/<uuid>.bin` |
| Logo (`settings.manage`) | 2 MB; PNG/JPG/WebP extension; must open with Pillow | `<data>/configuration/logo.<ext>` |
| BOQ import | 10 MB; CSV or XLSX | Not stored; parsed and validated row by row |

Only the base name of an uploaded filename is used; paths in filenames are discarded.

## Downloads and previews

* **Downloads** (`/api/files/{id}/download`, version downloads, HR documents, reports, transmittals): `Content-Disposition: attachment`, `application/octet-stream` for files, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.
* **Previews** only for PDF, PNG, JPEG, WebP, GIF, TXT, CSV, MD. Text types are served as `text/plain` with `Content-Security-Policy: sandbox; default-src 'none'…`. **SVG is never previewed inline** (can carry script); it downloads as an attachment. PDF previews are served without the sandbox CSP so the browser's PDF viewer works.
* Every preview/download is logged in `file_access_log` (explicit actions only).

## No execution of uploaded or indexed content

* The application never executes, opens with an external program, or interprets uploaded or indexed files. There is no subprocess call on file content.
* Macros, CAD/BIM scripts (e.g. AutoLISP, Dynamo) and embedded content are never run. XLSX imports use openpyxl with `read_only=True, data_only=True` (formulas are not evaluated, macros are ignored).
* Uploaded files are stored under random names inside the data folder, never inside a web-served directory.

## Authorization

Role/permission checks, project and task visibility, and per-file effective permissions (inheritance, deny-overrides) are described in [PERMISSIONS.md](PERMISSIONS.md). Unauthorised objects are reported as "not found". Search results are filtered per row before they leave the server (test scenario 28).

## No surveillance features

The code contains no keystroke logging, screen capture, webcam/microphone use, location tracking, browsing history collection, idle/activity tracking or productivity scoring. Attendance is self-reported check-in/out. The file access log records only explicit preview/download actions and is documented as "not a productivity metric". Administrators cannot read private conversations through the application.

## Audit log

`audit_logs` records who did what, when, from which IP (where available): sign-ins and failed sign-ins, password changes/resets, role and permission changes, (de)activation, setup completion, storage registration/updates/removal/exclusions, scans with changes, disconnections, mapping decisions, file permission grants/revokes, access-request decisions, file approvals and version uploads, task lifecycle, drawing state changes, transfers and acknowledgements, transmittal creation/approval/delivery/ZIP export, settings/network/logo changes, backups/test restores/restores, demo load/removal, salary and HR document changes. Readable with `audit.view`. There is no API to edit or delete entries (anyone with direct database access could).

## Secrets

* No secrets in environment variables or the repository; `.gitignore` excludes data folders, databases, credentials, keys and real project file types.
* `config.json` contains a `secret_key` field generated on first start; it is currently **unused**.

## Known limitations

| # | Limitation |
|---|---|
| 1 | Not externally audited; LAN deployment not tested in a real office. |
| 2 | Builds are not code-signed. |
| 3 | Data at rest is not encrypted. Anyone with access to the data folder or backups (database, uploads, snapshots, messages) can read it. The Windows installer grants *Users: Modify* on `%ProgramData%\DialogueStudioOS`, so every local Windows account on the server PC has that access. |
| 4 | The login rate limiter is in memory; restarting the server resets it (the account lockout persists). |
| 5 | HTTP by default; on a LAN without TLS, traffic (including passwords) is unencrypted on the office network. |
| 6 | `employees.view_all` is not enforced; the employee directory (non-private fields) is visible to all signed-in users. |
| 7 | PDF previews are served inline without the sandbox CSP (browser PDF viewers may run PDF JavaScript in their own sandbox). |
| 8 | Snapshot "immutability" is a read-only file attribute plus the absence of any modify/delete API; it is not cryptographic sealing. SHA-256 values allow later verification. |
| 9 | `message_retention_days` is stored but not enforced; messages are kept indefinitely. |
