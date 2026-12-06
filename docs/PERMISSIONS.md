# Permissions

Access is decided in three layers:

1. **Global role + per-user special permissions** → a set of permission keys (`security/rbac.py`, `security/auth.py:load_permissions`).
2. **Project membership and project role** → which projects/tasks a user can see and manage (`services/access.py`).
3. **File permissions** → effective actions per file, with inheritance and deny-overrides (`FileAccess`, see [FILE-MANAGEMENT.md](FILE-MANAGEMENT.md#6-file-permissions)).

All checks are made on the server. The frontend hides navigation items the user cannot use (`frontend/src/layouts/nav.ts`), but hiding is cosmetic; the API enforces.

## Roles × permissions

✔ = granted by the role. Roles are seeded once; afterwards only the Super Administrator role is automatically topped up with new permissions on upgrade.

| Permission | Meaning | Super Admin | Admin | Project Manager | Employee |
|---|---|:-:|:-:|:-:|:-:|
| `users.manage` | Create/deactivate/reset accounts, change roles | ✔ | | | |
| `permissions.manage` | Grant special permissions to users | ✔ | | | |
| `employees.manage` | Create/edit employee profiles, departments, designations; create Employee/PM accounts, reset their passwords, (de)activate them | ✔ | ✔ | | |
| `employees.view_all` | View the employee directory | ✔ | ✔ | ✔ | |
| `hr.view_private` | Restricted HR fields, HR notes, HR documents | ✔ | | | |
| `salary.view` | View salary history | ✔ | | | |
| `salary.manage` | Add salary records | ✔ | | | |
| `projects.create` | Create projects | ✔ | ✔ | | |
| `projects.view_all` | See all projects (not only own) | ✔ | ✔ | | |
| `projects.manage_all` | Edit any project; set project manager; add *manager* members | ✔ | ✔ | | |
| `finance.view` | Project fee, contract value, costs, milestones, expenses, financial notes | ✔ | ✔ | | |
| `clients.view` | Client directory incl. private contact details | ✔ | ✔ | | |
| `clients.manage` | Create/edit clients, log interactions | ✔ | ✔ | | |
| `consultants.manage` | Create/edit consultants & contractors | ✔ | ✔ | ✔ | |
| `tasks.manage_all` | Create/assign/reassign tasks in any project; see all tasks | ✔ | ✔ | | |
| `tasks.approve_all` | Approve deliverables in any project | ✔ | ✔ | | |
| `files.admin` | All actions on all indexed files and their permissions | ✔ | | | |
| `storage.manage` | Register roots, approve mappings, run scans, browse server folders | ✔ | | | |
| `transmittals.approve` | Approve external transmittals | ✔ | ✔ | | |
| `leave.approve` | Approve leave and attendance corrections | ✔ | ✔ | | |
| `timesheets.approve` | Approve anyone's timesheets | ✔ | ✔ | | |
| `attendance.view_all` | See everyone's attendance | ✔ | ✔ | | |
| `reports.view` | Office-wide reports and the admin dashboard | ✔ | ✔ | ✔ | |
| `audit.view` | Activity / audit log | ✔ | ✔ | | |
| `backup.manage` | Create, verify, test-restore backups (live restore also needs Super Admin) | ✔ | | | |
| `settings.manage` | Settings, branding, network mode, holidays, leave policies, diagnostics | ✔ | | | |
| `announcements.post` | Post in the office announcements channel | ✔ | ✔ | | |
| `demo.manage` | Load/remove demo data, see demo credentials | ✔ | | | |

Notes verified in code:

* `employees.view_all` is assigned but **not enforced**: any signed-in user can list employees and see directory fields (name, designation, department, work email/phone, skills, status, capacity). Private HR fields are always filtered.
* Live database restore additionally requires the role `super_admin` (`api/system.py`).
* Administrators do **not** have storage, backup, settings, HR-private or salary permissions by default.

## Per-user special permissions

`PUT /api/users/{id}/permissions` (needs `permissions.manage`) replaces a user's extra grants. Only these keys can be granted individually:

`hr.view_private`, `salary.view`, `salary.manage`, `finance.view`, `clients.view`, `leave.approve`, `timesheets.approve`, `transmittals.approve`, `announcements.post`, `reports.view`, `attendance.view_all`, `employees.manage`, `storage.manage`, `files.admin`, `backup.manage`.

Not grantable individually: `users.manage`, `permissions.manage`, `settings.manage`, `demo.manage`, project/task-wide permissions — use a role for those. Changes take effect on the user's next request (permissions are loaded per request).

## Project visibility

| Who | Sees |
|---|---|
| `projects.view_all` | All projects |
| Everyone else | Projects where they are a `project_members` row or the project's `manager_id` |

Invisible projects return 404. Drawings, transmittals, meetings with a project, reports and calendar entries follow the same visibility.

## Project roles

Stored per member: `manager`, `architect`, `designer`, `member`, `site`, `viewer`, plus a `can_approve` flag. The user set as the project's `manager_id` is treated as `manager` even without a member row.

| Capability | Who |
|---|---|
| View project, project chat channel | any member / manager |
| Manage project (edit, members except *manager*, phases, milestones, consultants) | `projects.manage_all` or project role `manager` |
| Create/assign/reassign tasks, attach/detach task files | `tasks.manage_all`, **or** project role `manager`/`architect` **and** global role Project Manager, Admin or Super Admin |
| Approve tasks, project phases; approve/issue drawings | `tasks.approve_all`, project role `manager`, `can_approve=true`, or project `manager_id`. Never one's own task; never a drawing one prepared (Super Admin excepted) |
| Approve project timesheets | `timesheets.approve`, or project manager for entries on that project |
| Edit BOQ/materials, import BOQ | project manager, `architect`, `designer` (`projects.manage_all` too) |
| Draft transmittals | any project member, project manager or `transmittals.approve` |
| All actions on files mapped to the project | project role `manager` (subject to explicit denies) |

### Task visibility

A task is visible to: holders of `tasks.manage_all` or `projects.view_all`; its active assignees, reviewer and assigner; and project members with role `manager` or `architect`. Only active assignees can start/submit; the reviewer (or a project approver) who is not an assignee can request revision/approve.

## File actions

| Action | Allows |
|---|---|
| `view` | See the file in listings/search and its details (required for everything else; without it the file is "not found") |
| `preview` | In-browser preview of PDF, PNG/JPEG/WebP/GIF, TXT/CSV/MD |
| `download` | Download the original (as attachment) and stored versions; also allows sending it in a transfer |
| `upload` | Upload a new version into application storage |
| `revise` | Upload a revision (same as upload for this API); granted to task assignees |
| `share` | Attach to tasks; grant recipients access while sending a transfer |
| `approve` | Approve the file (records the approved source state) |
| `manage` | All of the above + manage permissions on that path, see access history, decide access requests |

Sources of access, inheritance and deny-overrides: [FILE-MANAGEMENT.md](FILE-MANAGEMENT.md#6-file-permissions).

## HR and salary separation

| Data | Visible to |
|---|---|
| Directory fields | All signed-in users |
| Personal phone/email, address, emergency contact | `hr.view_private`, and the employee themself |
| HR notes | `hr.view_private` only (not the employee) |
| HR documents | `hr.view_private` (upload + download), the employee (download) |
| Salary history | `salary.view` only — **not** implied by `hr.view_private`, by Admin role, or by being the employee |
| Editing private fields | `employees.manage` **and** `hr.view_private` |
| Adding salary records | `salary.manage` |

Leave on the calendar shows colleagues only "on leave"; the category and reason are not shown.

## Messaging privacy

* Every chat operation (list, read, post, pin, members, search, WebSocket subscribe) requires a `chat_members` row for that conversation.
* There is **no administrator endpoint or UI to read other people's conversations** — the Super Administrator included. Department channels are created by `employees.manage`; announcement posting needs `announcements.post`.
* Message bodies are not written to the audit log.
* Limitation: anyone with direct access to the database file or its backups (e.g. the Windows account on the server PC) can read stored messages. Protect the server PC and backup location accordingly.

## Who can do what in User Management

| Action | Required |
|---|---|
| List users | `users.manage` or `employees.manage` |
| Create account (with employee) | `employees.manage`; only Employee/PM roles unless `users.manage` |
| Change role | `users.manage`; not own role; last active Super Admin cannot be demoted |
| Activate/deactivate, reset password | `users.manage`, or `employees.manage` for Employee/PM accounts; not yourself |
| Revoke a user's sessions | `users.manage` |
| Special permissions | `permissions.manage` |
