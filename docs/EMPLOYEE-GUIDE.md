# Employee guide

## Signing in

* Open the address your administrator gives you (on the server PC: `http://127.0.0.1:8780`; on other office PCs: `http://<server address>:8780` if LAN access is enabled).
* First sign-in uses a **temporary password** handed to you by the administrator. You must choose a new one before you can do anything else: at least 10 characters, not containing your username, not a common password, and using at least two of lowercase, uppercase, digits, symbols.
* Changing your password signs out your other sessions. *Account* also lists your active sessions (device/browser, IP, last seen) and lets you sign one out.
* After 8 failed attempts in 5 minutes you must wait; after 10 consecutive failures the account is locked for 15 minutes (the administrator can reset your password).
* Sessions last 12 hours by default. Never share your password — administrators will never ask for it.

## Dashboard and notifications

Your dashboard shows your tasks, deadlines, items awaiting you and recent activity. The bell shows notifications (new tasks, review results, transfers, mentions, leave decisions, overdue tasks). In *Account* you can turn off some non-critical notification types (new messages, new files, upcoming deadlines, transfer acknowledgements). Critical notifications are always delivered.

## My Tasks

| Step | What you do | What happens |
|---|---|---|
| Start | *Start* (only assignees) | Status *in progress*; refused while a task it depends on is still open |
| Work | Open attached files, add comments, log time | Attached files are available to you while the task is open |
| Submit | *Submit for review*, choose the file (and optionally an uploaded version), add comments | The exact file state (SHA-256) is recorded; reviewer is notified |
| Revision | Reviewer asks for changes with comments | Status *revision required*; you fix and resubmit |
| Approved | Reviewer approves | If the file changed after you submitted, approval is refused and you are asked to resubmit |

You cannot approve your own work.

## Files

* *File Explorer* shows only the folders and files you are allowed to see — typically files attached to your tasks, folders shared with your project team, or files shared with you personally.
* Actions depend on your permission: **view**, **preview** (PDF, images, text in the browser), **download**, **upload/revise** (store a new version in the application — the original folder is not changed), **share**, **approve**, **manage**.
* CAD/BIM/3D files (DWG, RVT, SKP …) cannot be previewed in the browser; download them or open them from the office drive (the file details show the native path when you have download rights).
* No file is ever moved, renamed or deleted by this system.
* If you can see a reference to a file but not open it, use *Request access*; the project manager/file administrator decides.
* *Mark for review* notifies the project manager. Favourites and recent files help you find things quickly.

## File Transfers (internal)

Send files to colleagues with a subject, message, purpose (for review, for information, for coordination, for approval, for revision, for construction, final delivery), priority and optional acknowledgement request.

* You can only send files you may download or share. If a recipient lacks access, the transfer is blocked unless you have *share* rights and choose to grant access while sending.
* The transfer records the exact file state (name, size, revision, SHA-256). Purposes *for construction* and *final delivery* also store an immutable snapshot.
* Recipients see the transfer in their inbox, open the files they are allowed to open, and click **Acknowledge** (optionally with a short note to the sender). Unacknowledged transfers are reminded after 24 hours.
* Drafts can be saved and sent later. Inbox views: inbox, pending acknowledgement, acknowledged, archived, sent, drafts.

## Messenger

* Direct messages with any active colleague; group chats; project channels (all project members, created automatically); task chats; department channels (created by administrators); office announcements (everyone reads; only authorized staff post).
* Replies, `@username` mentions (notify the person), pins, read receipts, typing indicator, online status, file links (recipients without access see "restricted file").
* You can delete your own messages. Only conversation members can read a conversation; there is no administrator view of private conversations in the application.

## Attendance, leave, timesheets

* **Attendance**: *Check in* (office, remote or site) and *Check out* once per day. Ask for a correction with a reason if you forgot; an approver decides. Nothing is tracked automatically — no location, screen or activity monitoring.
* **Leave**: choose a category, dates and reason; see your balance; cancel your own pending or approved request. You are notified of the decision.
* **Timesheets**: add entries per project/task (hours, billable, notes) or use the timer, then submit a week for approval. Only draft or returned (rejected) entries can be edited or deleted; submitted and approved entries are locked.

## Projects, calendar, reports

* *Projects* lists projects you are a member of (or all, for roles with that permission). Inside: team, phases, tasks, files, drawings, meetings, site reports, RFIs and materials, depending on your project role.
* *Calendar* shows deadlines of tasks you can see, milestones and target dates of your projects, meetings you may see, site visit reports, holidays, and colleagues' approved leave (only "on leave" — never the category or reason).
* *Reports* shows the reports your permissions allow (for everyone: upcoming deadlines, overdue tasks, drawing register, issued documents, transmittals, site issues — limited to your projects).

## Your personal data

You can see your own private HR fields (personal contact, address, emergency contact) and your own HR documents. HR notes and salary information are visible only to staff with the corresponding permission. Colleagues see only directory information (name, designation, department, work contact, skills).
