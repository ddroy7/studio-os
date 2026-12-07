# Database schema

SQLite database at `<data>/database/studioos.sqlite3` (or `database_path` in `config.json`). Source of truth: `backend/app/models/*.py` and `backend/migrations/versions/0001_initial_schema.py` (68 tables + the FTS5 table `search_index`).

## Engine settings

Every connection (`backend/app/db.py`) runs:

| PRAGMA | Value | Why |
|---|---|---|
| `journal_mode` | `WAL` | Readers do not block the writer; safe online backups |
| `foreign_keys` | `ON` | Enforces the `ON DELETE CASCADE / SET NULL` rules below |
| `busy_timeout` | `10000` ms | Waits instead of failing on short write locks |
| `synchronous` | `NORMAL` | Standard durability/performance trade-off for WAL |

Conventions: integer primary key `id`; timestamps are **naive UTC** (`DateTime` without timezone; the API serialises them with a trailing `Z`); `created_at`/`updated_at` from `TimestampMixin`; `is_demo` (indexed boolean) from `DemoMixin` marks rows created by demo mode. JSON columns use SQLite JSON text. FK behaviour is noted as *cascade* (child deleted with parent) or *set null*.

## Migrations

* Alembic, script location `backend/migrations`, `render_as_batch=True` (SQLite-safe ALTERs). The URL comes from the app configuration (`alembic.ini` leaves it empty).
* Current head: `0001` (initial schema). The FTS5 table is created by raw SQL in the migration and excluded from autogenerate comparisons.
* Migration runs automatically at server start and with `--migrate-only` (installer). If the database already exists at an older revision, `bootstrap.migrate()` first writes `studioos-pre_update-<old rev>-<timestamp>.sqlite3` to the backup folder using the SQLite online backup API, runs `PRAGMA integrity_check` on it and **aborts the migration** if it is not `ok`. This pre-update backup is a file only; it is not listed in `backup_records`.
* At 0.1.0 no second revision exists, so the upgrade path is implemented but not yet exercised.

## Identity, access and administration (`models/core.py`)

| Table | Purpose | Key columns / notes |
|---|---|---|
| `roles` | 4 roles | `key` (unique: super_admin, admin, project_manager, employee), `name`, `rank` |
| `permissions` | Permission catalogue | `key` (unique), `description` — seeded from `security/rbac.py` |
| `role_permissions` | Role → permission | composite PK; cascade on both FKs |
| `user_permissions` | Per-user extra grants | composite PK; cascade |
| `users` | Accounts | `username` (unique), `password_hash` (Argon2id), `role_id`, `is_active`, `must_change_password`, `last_login_at`, `failed_logins`, `locked_until`, `theme`, `notification_prefs` (JSON), `is_demo` |
| `sessions` | Server-side sessions | `token_hash` (SHA-256 of cookie token, unique), `csrf_token`, `user_id` (cascade), `expires_at`, `last_seen_at`, `ip`, `user_agent`, `revoked` |
| `departments` | Departments | `name` unique |
| `designations` | Job titles list | `name` unique, `sort_order` |
| `employees` | Staff profiles | `employee_code` unique, `user_id` (unique, set null), names, `designation`, `department_id`, `joining_date`, `employment_type`, `reporting_manager_id`, work contact, `skills`/`software` (JSON), `status`, `weekly_capacity_hours`; **restricted**: `personal_phone`, `personal_email`, `address`, `emergency_contact`, `hr_notes`; `onboarding_checklist`/`offboarding_checklist` (JSON) |
| `salary_records` | Compensation history | `employee_id` (cascade), `effective_date`, `monthly_amount`, `currency` (BDT), `note` — `salary.view`/`salary.manage` only |
| `employee_documents` | HR documents | `stored_path` relative to `<data>` (under `uploads/hr/`), `original_name`, `size`, `uploaded_by` |
| `application_settings` | Office settings | `key` PK, `value` JSON. Defaults live in code (`services/common.py`) and apply until a key is saved |
| `audit_logs` | Activity / audit log | `at`, `user_id` (set null), `action`, `entity_type`, `entity_id`, `project_id`, `summary`, `data` (JSON), `ip` |
| `notifications` | In-app notifications | `user_id` (cascade), `kind`, `title`, `body`, `link`, `critical`, `dedupe_key`, `read_at`; unique `(user_id, dedupe_key)` |
| `backup_records` | Backup catalogue | `kind` (manual, scheduled, pre_update*, pre_restore, restore_log), `path`, `size`, `sha256`, `status` (ok, verified, failed, deleted), `verified_at`, `message`, `created_by`, `restored_at` |

\* `pre_update` backups are written as files by the migration step but not inserted into this table.

## Clients, consultants, projects (`models/projects.py`)

| Table | Purpose | Key columns / notes |
|---|---|---|
| `clients` | Clients | `client_code` unique, `kind`, `name`; private: `email`, `phone`, `address`; `requirements`, `agreements`, `follow_up_date`, `notes`, `status` (potential, active, previous, inactive) |
| `client_contacts` | Contact persons | `client_id` cascade |
| `client_interactions` | Communication history | `client_id` or `consultant_id` (cascade), `channel` (call, email, meeting, site, note), `summary`, `user_id` |
| `consultants` | Consultants, contractors, suppliers | `name`, `kind`, `category`, contact fields, `expertise`, `notes` |
| `project_templates` | Phase templates | `key` unique, `phases` JSON (`name`, `requires_approval`, `deliverables`), `is_builtin` — seeded: standard, interior, renovation, competition |
| `projects` | Projects | `code` unique, `name`, `client_id` (set null), `project_type`, location/address/description, areas, scope/services, `manager_id` (users, set null), dates, `current_phase`, `status`, `priority`, `progress`, `tags`, `source`, `data_origin` (business, public_verified, fictional_demo), `template_key`; **restricted (finance.view)**: `fee`, `contract_value`, `estimated_construction_cost`, `payment_milestones`, `expenses`, `financial_notes` |
| `project_aliases` | Alternative names (folder matching) | unique `(project_id, alias)`; cascade |
| `project_members` | Team | unique `(project_id, user_id)`; `project_role` (manager, architect, designer, member, site, viewer), `responsibility`, `can_approve` |
| `project_consultants` | Consultants on a project | unique `(project_id, consultant_id)`, `role` |
| `project_phases` | Phases | `name`, `sort_order`, `status`, dates, `deliverables`, `requires_approval`, `approved_by/at` |
| `project_milestones` | Milestones/submissions | `phase_id` (set null), `title`, `due_date`, `kind`, `done` |
| `project_notes` | Notes / discussion | `user_id`, `body` |

## Work, HR, site (`models/work.py`)

| Table | Purpose | Key columns / notes |
|---|---|---|
| `tasks` | Tasks | `project_id` (cascade), `phase_id`, `parent_id`, `title`, `description`, `assigned_by`, `reviewer_id`, `priority`, `status` (todo, in_progress, blocked, submitted, revision_required, approved, completed, cancelled), dates, `estimated_hours`, `progress`, `checklist`, `recurrence`, `related_drawing_ids`, `source`, `completed_at` |
| `task_assignees` | Assignment history | `active`, `assigned_at`, `assigned_by`, `unassigned_at` — reassignment deactivates rows instead of deleting |
| `task_dependencies` | Dependencies | composite PK `(task_id, depends_on_id)` |
| `task_attachments` | Files on a task | unique `(task_id, file_id)`; `grants_access` (default true) |
| `task_comments` | Comments | |
| `task_reviews` | Submission/review history | `kind` (submission, revision_required, approved, reassigned), `comments`, `file_id`, `file_version_id` |
| `timesheets` | Time entries | `user_id`, `project_id`, `task_id`, `work_date`, `hours`, `billable`, `status` (draft, submitted, approved, rejected), `approved_by/at`, `timer_started_at` |
| `attendance` | Daily attendance | unique `(user_id, work_date)`; `check_in`, `check_out`, `mode` (office, remote, site, leave, absent), `note` |
| `attendance_corrections` | Correction requests | requested times/mode, `reason`, `status`, `decided_by` |
| `holidays` | Public/office holidays | `day` unique, `name` |
| `leave_policies` | Leave categories | `category` unique, `annual_days` (seeded 0 — configure), `requires_approval`, `active` |
| `leave_requests` | Leave | `policy_id`, dates, `days`, `reason`, `status` (pending, approved, rejected, cancelled), decision fields |
| `meetings` | Meetings | `project_id`, `kind` (internal, client, site_visit, review, submission), times, `location`, `agenda`, `minutes`, `decisions`, `action_items` (JSON), `external_attendees` |
| `meeting_attendees` | Attendees | composite PK |
| `site_reports` | Site visit reports | `visit_date`, `visitor_id`, `contractor_id`, progress/observations/decisions, `photo_file_ids` |
| `site_issues` | Site issues | `category`, `description`, `responsible_id`, `follow_up_date`, `status`, `task_id` |
| `rfis` | Requests for information | `number`, `subject`, `question`, `raised_by`, `assigned_to`, `due_date`, `response`, `status` |
| `materials` | BOQ / materials | `item_code`, `description`, `specification`, `unit`, `quantity`, estimated/quoted/approved rate, `supplier_id`, approval and delivery status, `related_file_ids` |
| `supplier_quotations` | Quotes per material | `supplier_id`/`supplier_name`, `rate`, `quoted_on` |

## Files and drawings (`models/files.py`)

| Table | Purpose | Key columns / notes |
|---|---|---|
| `storage_roots` | Registered folders | `name`, `path` (absolute or UNC, as seen by the server), `kind`, `monitoring`, `use_watchdog`, `scan_interval_minutes` (30), `status` (pending, online, scanning, disconnected, error, disabled), `status_message`, `last_scan_at`, `file_count`, `excluded_patterns`, `hash_max_mb` (64) |
| `project_folder_mappings` | Folder → project | unique `(storage_root_id, rel_path)`; `project_id` (approved), `suggested_project_id`, `confidence`, `reason`, `status` (pending, suggested, approved, rejected, excluded), `decided_by/at` |
| `mapping_history` | Mapping decisions | `action`, `old_project_id`, `new_project_id`, `note`, `user_id` |
| `file_records` | File/folder index | unique `(storage_root_id, rel_path)`; index `(storage_root_id, parent_path)`; `name`, `is_dir`, `extension`, `category`, `size`, `created_fs`, `modified_fs`, `discovered_at`, `last_seen_at`, `last_change` (new, modified, renamed, moved, missing, restored), `status` (active, missing), `project_id`, `detected_revision`, `content_hash` (SHA-256), `review_status`, `previous_path` |
| `file_versions` | App-managed versions | `version_no`, `label`, `kind` (source = recorded state of the original, no copy; upload = file in `uploads/versions/`; snapshot = immutable copy in `issued-documents/`), `stored_path`, `original_name`, `size`, `sha256`, `source_mtime`, `note`, `created_by`, `immutable` |
| `file_permissions` | Grants and denies | `storage_root_id`, `rel_path` ("" = whole root), `is_folder`, `principal_type` (user, project_team, project_role, department, role), `principal_id`, `principal_value`, `actions` (JSON), `effect` (allow, deny), `granted_by`, `note` |
| `access_requests` | Requests for file access | `file_id`, `user_id`, `actions`, `reason`, `status`, `decided_by` |
| `file_access_log` | Explicit file actions | `file_id`, `user_id`, `action` (preview, download, download_version), `at` |
| `file_comments` | Comments on files | |
| `file_favorites` | Favourites | composite PK |
| `file_scan_jobs` | Scan history | `kind` (full, incremental, reconcile), `status` (running, done, failed, disconnected), times, `stats` (JSON), `message` |
| `drawing_register` | Drawing register | unique `(project_id, drawing_number)`; `title`, `discipline`, `phase`, `current_revision`, prepared/checked/approved by, `issue_date`, `issue_purpose`, `file_id`, `status` (wip, shared, under_review, approved, issued, superseded, archived), `related_task_ids` |
| `drawing_revisions` | Append-only drawing history | `revision`, `status`, `file_id`, `file_version_id`, `sha256`, `issue_purpose`, `note`, `user_id`, `at` |

Important cascade: `file_records.storage_root_id` cascades, and many tables reference `file_records` with cascade (`file_versions`, `task_attachments`, `transfer_attachments`, `message_attachments`, `file_permissions` via the root, `access_requests`, `file_access_log`, `file_comments`, `file_favorites`). **Unregistering a storage location therefore deletes those rows too** (files on disk, including snapshot copies in `issued-documents`, are not deleted). See [FILE-MANAGEMENT.md](FILE-MANAGEMENT.md#removing-a-storage-location).

## Transfers, transmittals, messenger (`models/comms.py`)

| Table | Purpose | Key columns / notes |
|---|---|---|
| `file_transfers` | Internal transfers | `sender_id`, `project_id`, `task_id`, `subject`, `message`, `purpose`, `priority`, `ack_required`, `expires_on`, `status` (draft, sent), `sent_at`, `sender_archived` |
| `transfer_recipients` | Recipients | unique `(transfer_id, user_id)`; `kind` (to, cc), `read_at`, `acknowledged_at`, `archived` |
| `transfer_attachments` | Exact file state sent | `file_id`, `file_version_id`, `name`, `size`, `modified_fs`, `revision`, `sha256` |
| `transmittals` | External transmittals | `number` unique (`TR-<project code>-<seq>`), `project_id`, `sender_id`, recipient organisation/name/contact, `consultant_id`, `client_id`, `subject`, `purpose`, `issue_date`, `remarks`, `status` (draft, pending_approval, approved, issued, cancelled), `approved_by/at`, `delivery_method`, `delivered_at`, `delivery_confirmation` |
| `transmittal_documents` | Listed documents | `file_id`, `drawing_id`, `snapshot_version_id`, `drawing_number`, `title`, `revision`, `file_format`, `copies`, `remarks` |
| `chat_channels` | Conversations | `kind` (direct, project, department, group, announcement, task), `name`, `project_id`, `department_id`, `task_id`, `direct_key` (unique "minId:maxId"), `created_by`, `archived` |
| `chat_members` | Membership | unique `(channel_id, user_id)`; `role`, `last_read_message_id`, `joined_at`, `muted` |
| `chat_messages` | Messages | `channel_id`, `user_id`, `body`, `reply_to_id`, `mentions`, `pinned`, `created_at`, `edited_at`, `deleted` (body cleared on delete) |
| `message_attachments` | File links in messages | `message_id`, `file_id` |

## Search index (FTS5)

```sql
CREATE VIRTUAL TABLE search_index USING fts5(
  entity_type UNINDEXED, entity_id UNINDEXED, project_id UNINDEXED, title, body,
  tokenize='unicode61 remove_diacritics 2');
```

| Entity | Title | Body |
|---|---|---|
| project | code + name | aliases, location, description, tags |
| task | title | description |
| employee | full + preferred name | designation, skills (private HR fields are **not** indexed) |
| client | name | contact person, requirements |
| consultant | name | category, expertise, contact person |
| meeting | title | agenda, minutes, decisions |
| drawing | number + title | discipline |
| message | — | body (removed when the message is deleted) |
| file | file name | relative path with `/` and `_` as spaces (file **contents are not indexed**) |

Queries are tokenised to at most 8 prefix terms (`"term"*`, Latin and Bengali characters). Results are re-authorised per row before returning (project visibility, task visibility, `FileAccess`, `clients.view`, channel membership). File entries are rebuilt after each scan of their root; `search.rebuild()` rebuilds everything (used after demo removal).
