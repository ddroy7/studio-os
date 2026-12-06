# Windows installation

Applies to the packaged build produced by `.github/workflows/release.yml` (PyInstaller + Inno Setup). The automated install test in that workflow runs on a GitHub-hosted Windows runner, **not on an office PC**; installation on the office's own computers has not been tested by the developer.

## Release artifacts

| File | What it is |
|---|---|
| `DialogueStudioOS-Setup.exe` | Installer (Inno Setup 6, 64-bit, requires administrator rights) |
| `DialogueStudioOS-Portable.zip` | Same program folder plus `portable.flag`; data stays next to the executable |
| `SHA256SUMS.txt` | SHA-256 checksums of the two files above |

Both contain two programs:

* `DialogueStudioOS-Server.exe` — the server (same flags as `python -m app.server`: `--port`, `--version`, `--migrate-only`, `--backup`, `--status`).
* `DialogueStudioOS.exe` — a small control panel: open the app, copy the address, start/stop/restart the server, back up now, open the data folder, write a diagnostics report (JSON in `logs\`, no passwords or database contents). If `pystray` is bundled (the release workflow installs it) it also shows a notification-area icon; closing the window then hides it and the server keeps running.

## Installer or portable?

| | Installer | Portable ZIP |
|---|---|---|
| Program location | `C:\Program Files\DialogueStudioOS` | Any folder you can write to (not Program Files) |
| Data location | `%ProgramData%\DialogueStudioOS` (normally `C:\ProgramData\DialogueStudioOS`) | `<extracted folder>\data` |
| Start menu / desktop shortcuts | Yes (desktop optional) | No |
| Start with Windows | Optional task (unchecked by default) | Manual |
| Firewall rule | Optional task (unchecked by default), Private profile only | None |
| Intended use | The office's main server PC | Evaluation/testing |

`%ProgramData%\DialogueStudioOS` is created with *Users: Modify* permission so the server works when started by a normal user. This also means **any local Windows account on that PC can read and modify the database, backups and uploads** — use the server PC only with trusted local accounts, and protect it with Windows sign-in.

## Verify the download first

In PowerShell, in the download folder:

```powershell
Get-FileHash .\DialogueStudioOS-Setup.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

The hash must match the line for that file exactly. If it does not, do not run the file.

## SmartScreen and code signing — honest statement

The builds are **not code-signed**. The release workflow contains no signing step and no certificate is configured. When you run the installer, Windows may show **"Windows protected your PC"** (SmartScreen) because the publisher is unknown.

* After verifying the SHA-256 checksum, a user who trusts the source can choose **More info → Run anyway**.
* **Never disable Microsoft Defender, SmartScreen or UAC** to install this software, and do not tell users to do so.
* If the office wants signed builds, a code-signing certificate must be obtained and a signing step added to `release.yml` (see [ROADMAP.md](ROADMAP.md)).

## Installer steps

1. Run `DialogueStudioOS-Setup.exe` (UAC prompt: administrator rights are required to write to Program Files).
2. Optional tasks:
   * *Create a desktop shortcut* (checked by default).
   * *Start the server automatically when Windows starts* — creates a shortcut in the **all-users Startup folder** that runs `DialogueStudioOS.exe --start`. No Windows service is installed.
   * *Allow office-network access on the PRIVATE network profile only (port 8780)* — runs `netsh advfirewall firewall add rule name="Dialogue Studio OS" dir=in action=allow protocol=TCP localport=8780 profile=private`. This does **not** enable LAN access by itself; that must still be enabled inside the app.
3. The installer runs `DialogueStudioOS-Server.exe --migrate-only` ("Preparing the database (existing data is preserved)…").
4. Optionally starts the control panel with `--start --open`, which starts the server and opens `http://127.0.0.1:8780` → first-run setup wizard (see [INSTALLATION.md](INSTALLATION.md#first-run-setup-wizard)).

The installer does not change Defender, SmartScreen or UAC settings and does not install services.

## Portable use

1. Extract the ZIP to a writable folder (e.g. `D:\DialogueStudioOS`).
2. Run `DialogueStudioOS.exe` → *Open Dialogue Studio OS*.
3. Data is in the `data` subfolder. Copy that folder to keep it.

## Updating

Run the newer installer over the existing installation. The data folder is reused; the migration step writes a verified pre-update backup if the database schema changes. Make your own backup first anyway (control panel → *Back up now*).

## Uninstalling

*Settings → Apps → Dialogue Studio OS → Uninstall*. The uninstaller:

* stops `DialogueStudioOS-Server.exe` and `DialogueStudioOS.exe` (forced `taskkill /F`),
* removes the firewall rule named "Dialogue Studio OS",
* removes program files and shortcuts,
* **keeps** `%ProgramData%\DialogueStudioOS` (database, backups, uploads, issued documents, logs) and shows a message saying so.

Original project folders were never modified. Delete the data folder manually only after confirming you have a restorable backup.

## Troubleshooting

| Problem | Check |
|---|---|
| Control panel says the server did not start | `%ProgramData%\DialogueStudioOS\logs\dsos.log`; port 8780 in use by another program; another server instance already running (exit code 3). |
| Two PCs both run the server against the same data folder | Prevented: the second one exits because of `server.lock`. |
| Stop from the control panel | Uses `taskkill /F` (forced). SQLite in WAL mode tolerates this, but stop when nobody is saving. |
| Other PCs cannot connect | See [LAN-DEPLOYMENT.md](LAN-DEPLOYMENT.md). |
| Server started from the installer's final page runs as administrator | The post-install launch inherits the installer's elevated rights. Close it and start the control panel normally (Start menu) for routine use. |
