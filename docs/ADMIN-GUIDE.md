# Administrator guide

For the Super Administrator, Administrators and anyone with management permissions. Permission names in `code` refer to [PERMISSIONS.md](PERMISSIONS.md).

## Roles at a glance

| Role | Typical person | Key difference |
|---|---|---|
| Super Administrator | Principal / IT owner | Has every permission, incl. users, special permissions, storage, backups, settings, demo data, HR-private and salary. Only role that can do a **live restore**. |
| Administrator | Office administrator | Runs the office: employees, projects, clients, tasks, approvals, reports, audit log, finance view. **No** storage, backup, settings, HR-private or salary access unless granted individually. |
| Project Manager / Project Architect | Project lead | Sees the employee directory, edits consultants, views reports; manages projects where they are the project manager. |
| Employee | Everyone else | Own tasks, files they are authorized for, own attendance/leave/timesheets, messaging. |

The setup wizard creates the first Super Administrator. At least one active Super Administrator must always exist (the last one cannot be demoted).

## People

### Create an employee and account (`employees.manage`)

*Employees → New*: name, designation, department, joining date, employment type (full time, part time, contractual, temporary, intern), reporting manager, work contact, skills/software, weekly capacity. HR-private fields (personal phone/email, address, emergency contact, HR notes) need `hr.view_private`.

Tick *create account* with a username and role. A **temporary password is shown once**; give it to the person directly (not by chat/email). They must change it on first sign-in; until then the API refuses everything except the password change.

* Holders of `employees.manage` without `users.manage` can only create *Employee* or *Project Manager* accounts.
* New employees get a default onboarding checklist (account, workstation/software, policies, project teams, folder access).

### Accounts (`users.manage`)

*User Management*: change role (revokes that user's sessions), activate/deactivate (deactivation revokes sessions immediately), **reset password** (new temporary password, forced change, clears lockout), revoke all sessions. You cannot change your own role or deactivate yourself.

There is no delete for users or employees; deactivate leavers instead (their history stays intact).

### Special permissions (`permissions.manage`, Super Administrator)

Grant individual permissions on top of a role, e.g. HR (`hr.view_private`), salary (`salary.view`, `salary.manage`), `finance.view`, `clients.view`, approvals, `storage.manage`, `files.admin`, `backup.manage`. Saving replaces the user's whole special-permission list. See [PERMISSIONS.md](PERMISSIONS.md#per-user-special-permissions).

### Departments and designations

Created by `employees.manage`. Designations are seeded with common architecture-office titles.

## Projects

* *Projects → New* (`projects.create`): code is suggested from the format in Settings (default `DS-{year}-{seq:03d}`), client, type, location, scope, dates, template (Standard, Interior, Renovation, Competition → phases; phases marked "approval" require approval), aliases (help folder matching), team.
* Financial fields (fee, contract value, estimated construction cost, payment milestones, expenses, financial notes) are only visible/editable with `finance.view`.
* Setting or changing the project manager needs `projects.manage_all`; so does adding someone with project role *manager*.
* Project roles: manager, architect, designer, member, site, viewer, plus a *can approve* flag. Effects are listed in [PERMISSIONS.md](PERMISSIONS.md#project-roles).
* Adding members also adds them to the project's chat channel; removing a member removes them from it.

## Storage (`storage.manage`)

See [FILE-MANAGEMENT.md](FILE-MANAGEMENT.md) for details.

1. *Storage Management → Add location*: absolute local path or UNC path. The built-in server-side folder browser lists folders only. Overlapping locations are refused.
2. A full scan runs in the background. Watch *jobs* and the root status (`pending`, `scanning`, `online`, `disconnected`, `error`, `disabled`).
3. Review **folder mappings**: each top-level folder (and folders inside year folders such as `2025/`) gets a suggested project with confidence and reason. *Approve* (optionally choosing another project), *Reject*, *Exclude* (stop indexing that folder), *Reset*, or create a *manual* mapping for any indexed folder. History is kept per mapping.
4. Set **file permissions** on folders/files (or ask project managers to do it for their projects).
5. *Duplicates* lists files with identical content hashes.

Settings per location: monitoring on/off, watchdog on/off (off for network shares, which rely on periodic reconciliation), scan interval (default 30 min), excluded paths, maximum file size to hash (default 64 MB).

*Remove location* deletes only the index and related permissions/mappings in the database; files on disk are not touched.

## Approvals

*Approvals* shows what you may decide: leave requests and attendance corrections (`leave.approve`), task reviews (reviewer or project approver), timesheets (`timesheets.approve`, or project manager for their projects), transmittals awaiting approval (`transmittals.approve`), drawings under review, file access requests (file `manage`). Nobody approves their own leave, timesheets or task work.

## Transmittals (formal external issue)

1. Draft (project manager, project member or `transmittals.approve`): recipient organisation/person, subject, purpose, documents (files and/or register drawings, revision, format, copies).
2. Submit → users with `transmittals.approve` are notified.
3. Approve (`transmittals.approve`): every listed file is copied into `issued-documents` as a read-only snapshot with SHA-256; linked drawings are marked *issued*.
4. Download the transmittal PDF and the ZIP (PDF + snapshot files + `MANIFEST.csv` with SHA-256).
5. Deliver by hand/courier/email **yourself**, then *Record delivery* (method, confirmation note, actual delivery date). **The system never sends email.**

## HR administration

* **Leave policies** (`settings.manage`): categories are seeded with 0 days as placeholders — configure the office's own entitlements; no statutory rules are built in.
* **Holidays** (`settings.manage`) and weekly holidays/work hours (Settings).
* **Attendance**: employees check in/out (office/remote/site); `attendance.view_all` sees everyone; corrections are approved with `leave.approve`. Times are recorded in UTC and displayed in the office timezone (default Asia/Dhaka).
* **Salary** (`salary.view` / `salary.manage`) is separate from HR-private data and is not visible even to the employee themself unless granted.
* **HR documents** (`hr.view_private`): uploaded to `<data>/uploads/hr/`, downloadable by HR and by the employee concerned.

## Settings (`settings.manage`)

| Setting | Notes |
|---|---|
| Company name, app name, tagline | Shown in UI and PDFs |
| Brand colours, logo | See [BRAND-GUIDELINES.md](BRAND-GUIDELINES.md). Logo: PNG/JPG/WebP under 2 MB. |
| Timezone, currency | Default `Asia/Dhaka`, `BDT` |
| Project code format | Placeholders `{year}`, `{yy}`, `{seq:03d}` |
| Drawing name pattern | Suggestion only; files are never renamed |
| Work hours, weekly holidays, default weekly capacity | Default 09:30–18:30, Friday, 40 h |
| Deadline warning days | Default 2 |
| Backup schedule | Daily on/off, time (default 02:00 office time), number kept (default 14) |
| Message retention days | Stored, **not enforced** in 0.1.0 |
| Network | LAN on/off, port; needs confirmation and a restart. See [LAN-DEPLOYMENT.md](LAN-DEPLOYMENT.md). |
| Demo data | Load / remove (`demo.manage`), shows demo account credentials |
| Diagnostics | Version, Python, platform, DB size, schema revision vs head, `integrity_check`, journal mode, storage roots, user counts, bind address |

## Backups

See [BACKUP-RESTORE.md](BACKUP-RESTORE.md). Daily automatic backup at 02:00 (if the server is running), manual backups, verification, isolated restore test, live restore (Super Administrator, type `RESTORE`).

## Audit log (`audit.view`)

*Activity Log* lists security- and business-relevant actions (sign-ins and failures, role/permission changes, password resets, storage changes and scans, mapping decisions, permission grants/revokes, file approvals/version uploads, task workflow, transfers, transmittals, settings, backups/restores, demo load/remove). Filters: text, action prefix, user, entity type, date range; paged. It does not contain message bodies. There is no UI to delete audit entries.

## Demo data

Demo rows are marked and listed under *Settings → Demo data*. *Remove* requires typing `REMOVE DEMO DATA`, creates a database backup first, deletes all demo rows and demo accounts (except your own), deletes the application's private copy of the demo folders and the demo credentials file. Real records are not touched.

## Regular tasks

| When | Task |
|---|---|
| Daily | Check notifications for "Storage disconnected" or "Database backup failed" (critical). |
| Weekly | Review pending folder mappings and access requests; check that backups are `verified`. |
| Monthly | Copy a recent backup off the server PC; run an isolated restore test; back up the project folders with your file-level backup tool. |
| On staff exit | Deactivate the account; reassign open tasks (reassignment keeps history); review file grants for that user. |
