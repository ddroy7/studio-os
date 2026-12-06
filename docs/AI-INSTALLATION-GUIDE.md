# AI assistant installation guide

A step-by-step checklist for an AI assistant (or any technician) installing Dialogue Studio OS for the office. Work through it in order, tick each item, and finish with an honest report. The office administrator ("the admin") is the human decision-maker throughout.

## Current release

| | |
|---|---|
| Version | **0.1.1 — pilot release** (GitHub pre-release; 0.1.0 remains available at `releases/tag/v0.1.0`) |
| Release page | https://github.com/ddroy7/dialogue-studio-os/releases/tag/v0.1.1 |
| Installer | https://github.com/ddroy7/dialogue-studio-os/releases/download/v0.1.1/DialogueStudioOS-Setup.exe |
| Portable ZIP | https://github.com/ddroy7/dialogue-studio-os/releases/download/v0.1.1/DialogueStudioOS-Portable.zip |
| Checksums | https://github.com/ddroy7/dialogue-studio-os/releases/download/v0.1.1/SHA256SUMS.txt |
| Windows guide | https://github.com/ddroy7/dialogue-studio-os/releases/download/v0.1.1/INSTALLATION-WINDOWS.md |

A ready-made prompt for ChatGPT or another assistant is in [CHATGPT-INSTALL-PROMPT.md](CHATGPT-INSTALL-PROMPT.md).

The repository is **private**. The links work only in a browser signed in to a GitHub account that has access to `ddroy7/dialogue-studio-os`. An AI assistant cannot download them itself: the admin (or a person they authorize) downloads the files on the office PC. Do not re-host the installer on a public site.

## Ground rules (read first)

* **Never ask for, receive, repeat or type passwords.** The admin types every password directly into the application. If the app displays a temporary password, tell the admin to read it from the screen; do not copy it into chat or files.
* **Never upload** confidential files, the database, backups, logs, `demo-credentials.json`, screenshots of private data or folder listings to any external service.
* **Never delete, move, rename or edit** office project files. Do not run cleanup tools in project folders.
* **Never reset, delete, overwrite or restore the database** without explicit admin authorization for that specific action, and only after a verified backup.
* **Only register folders the admin explicitly approves**, one path at a time, read back to the admin.
* **Do not disable** Microsoft Defender, SmartScreen, UAC or the firewall. Do not port-forward to the internet.
* Enable LAN access **only** with explicit admin approval.
* If something fails, stop and report; do not improvise destructive fixes.

## Checklist

### A. Preparation

- [ ] Confirm with the admin which PC will be the server (always-on office PC recommended) and that it has Windows sign-in protection. Note: all local Windows users on that PC can read the data folder (see [WINDOWS-INSTALLATION.md](WINDOWS-INSTALLATION.md)).
- [ ] Confirm where backups should go (ideally a second disk or NAS folder the server can reach).
- [ ] Ask the admin for the list of project folders to register **later** (paths only). Do not browse or open their contents.

### B. Verify the download

- [ ] The admin, signed in to GitHub with access to the private repository, downloads `DialogueStudioOS-Setup.exe` and `SHA256SUMS.txt` from the [release page](https://github.com/ddroy7/dialogue-studio-os/releases/tag/v0.1.1) into `Downloads`.
- [ ] In PowerShell: `cd $HOME\Downloads; (Get-FileHash .\DialogueStudioOS-Setup.exe -Algorithm SHA256).Hash.ToLower()` and compare with the `DialogueStudioOS-Setup.exe` line in `SHA256SUMS.txt` (`Get-Content .\SHA256SUMS.txt`). **Stop if they differ.**
- [ ] Tell the admin the build is unsigned and SmartScreen may warn; the admin decides whether to choose *More info → Run anyway*.

### C. Install

- [ ] Run the installer (admin approves the UAC prompt).
- [ ] Leave *Allow office-network access* **unchecked** unless the admin has already decided on LAN use.
- [ ] *Start with Windows*: only if the admin wants it on this PC.
- [ ] Let the installer finish the "Preparing the database" step.
- [ ] Confirm: `"C:\Program Files\DialogueStudioOS\DialogueStudioOS-Server.exe" --version` prints `0.1.1`.

(Source install instead: [INSTALLATION.md](INSTALLATION.md).)

### D. First-run setup wizard — the admin types the password

- [ ] Open `http://127.0.0.1:8780` on the server PC. The wizard must appear (if it does not, someone already completed setup — stop and ask).
- [ ] Choose **server** mode for real use (or **demo** only if the admin explicitly wants a demonstration install).
- [ ] The admin types full name, username and password for the Super Administrator. Do not look at or record the password.
- [ ] Backup folder: the path the admin chose (or leave empty for the default).
- [ ] Project folders: leave **empty** here unless the admin approved specific paths; it is easier to add them one by one in Storage Management.
- [ ] LAN access: leave **off**.

### E. Register project folders (explicit approval per folder)

For each path on the admin's approved list:

- [ ] Read the exact path back to the admin and get a clear "yes".
- [ ] *Storage Management → Add location*: absolute path or UNC path (`\\NAS\Projects`). The server account must be able to read it.
- [ ] Wait for the scan to complete; check file count and status (`online`).
- [ ] Review folder→project suggestions with the admin. Each shows a confidence and reason. Approve, reject or exclude **only on the admin's instruction**.

Indexing is read-only: nothing in these folders is changed.

### F. Functional test with a temporary test employee

There is **no delete for users, employees, projects or tasks** in this version; test records can only be deactivated/archived. Name them clearly so they are recognisable afterwards (e.g. `TEST Temporary Employee`, username `test.temp`, project `TEST – Installation check`). Alternative: run the functional test against a throwaway data folder (`DSOS_DATA_DIR`) on a source install so nothing remains in the office database.

- [ ] Create a test employee with an account (role *Employee*). The app shows a one-time temporary password **to the admin**.
- [ ] In a second browser (or private window), the admin signs in as the test user and sets a new password (forced change).
- [ ] Create a test project (or use an existing one only with permission), add the test user and the admin as members.
- [ ] Create a task for the test user and attach a file from an approved, mapped folder; confirm the test user can preview/download that file and **cannot** see unrelated files.
- [ ] **File transfer**: from the admin, send the file to the test user; test user opens it and clicks *Acknowledge*; sender sees the acknowledgement.
- [ ] **Messaging**: open a direct message between the two sessions; confirm messages appear live in both windows.
- [ ] Optional: submit the task for review, request a revision, resubmit, approve.

### G. Backup

- [ ] *Backup and Restore → Create backup*. Status must be `verified` (integrity check passed, SHA-256 recorded).
- [ ] *Verify* the backup and run *Test restore (isolated)* — this restores into a temporary folder only.
- [ ] Do **not** run a live restore unless the admin explicitly asks.
- [ ] Remind the admin that backups cover the **database only**, not the project files themselves (see [BACKUP-RESTORE.md](BACKUP-RESTORE.md)).

### H. Optional: LAN access (only with explicit admin approval)

- [ ] Admin confirms the PC is on the private office network and not exposed to the internet.
- [ ] *Settings → Network → Enable* (confirmation checkbox) → restart the server.
- [ ] Windows firewall: allow TCP 8780 on the **Private** profile only (installer task or `netsh` rule). Ensure the office network is set to *Private* in Windows.
- [ ] Test from one other office PC: `http://<server-ip>:8780`.
- [ ] Record that LAN use is **untested by the developer** in a real office; report what you observed. See [LAN-DEPLOYMENT.md](LAN-DEPLOYMENT.md).

### I. Clean up

- [ ] Deactivate the temporary test user (*User Management → Deactivate*); this revokes its sessions.
- [ ] Set the test project status to *cancelled* or *archived*; remove test grants under file permissions if any were added.
- [ ] Storage locations added only for testing: turn *monitoring off*. Unregistering is refused while tasks, transfers, messages, versions or comments refer to its files (this protects history); files on disk are never touched either way.
- [ ] If demo data was loaded and is no longer wanted: *Settings → Demo data → Remove* (type `REMOVE DEMO DATA`). A backup is created first.
- [ ] Close any browser sessions you used.

### J. Report honestly

Give the admin a short written report:

| Item | Result (tested / not tested / failed + details) |
|---|---|
| Checksum verified | |
| Installer ran; version | |
| Setup wizard completed (admin typed password) | |
| Folders registered (paths, file counts, approved mappings) | |
| Test employee: forced password change | |
| Task + file authorization | |
| File transfer + acknowledgement | |
| Live messaging | |
| Backup created, verified, isolated restore test | |
| LAN enabled? tested from which PC? | |
| Test records deactivated/archived (list them) | |
| Anything skipped, unexpected or unresolved | |

Do not state that something works unless you saw it work on this installation.
