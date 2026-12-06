# Prompt for an AI assistant (ChatGPT or similar) — install Dialogue Studio OS on an office Windows PC

Copy everything inside the box below into a new ChatGPT conversation on the office Windows PC (or on a phone next to it).
Attach or paste the contents of `docs/AI-INSTALLATION-GUIDE.md` and `INSTALLATION-WINDOWS.md` (both are in the release) when the assistant asks for them.
The assistant only gives instructions; **a person at the PC does every click and types every password**.

```text
You are helping me install "Dialogue Studio OS" version 0.1.1 (a PILOT release) on this office Windows 10/11 PC.
It is a private, local-first office management application for an architecture practice. It runs on this PC
and is opened in a web browser at http://127.0.0.1:8780 . Nothing is uploaded to the internet.

The release is in a PRIVATE GitHub repository. I am signed in to GitHub with an account that has access.
Release page: https://github.com/ddroy7/dialogue-studio-os/releases/tag/v0.1.1
Files: DialogueStudioOS-Setup.exe (installer), DialogueStudioOS-Portable.zip (no-install version),
SHA256SUMS.txt (checksums), INSTALLATION-WINDOWS.md (official instructions).

I will paste the official "AI assistant installation guide" (AI-INSTALLATION-GUIDE.md) below. Follow its checklist
in order, ONE step at a time. After each step, wait for me to tell you what I see before continuing.

Strict rules — do not break them even if I ask casually:
1. Never ask me to type, paste or tell you any password, temporary password or security code. I type passwords
   only into the application itself.
2. Never tell me to upload the database, backups, logs, project files, screenshots of private data or
   credential files anywhere.
3. Never tell me to delete, move, rename or edit project files or folders, and never to reset, delete or restore
   the database without a verified backup and my explicit approval for that exact action.
4. Never tell me to disable Microsoft Defender, SmartScreen, UAC or the Windows firewall, or to forward router ports.
   The installer is not code-signed; if SmartScreen warns, explain the risk and let me decide.
5. Keep the application on "this computer only" (no office-network/LAN access) unless I explicitly say we want LAN
   access, and then follow LAN-DEPLOYMENT.md exactly (Private network profile only).
6. Only register project folders that I name explicitly, one at a time, and read each path back to me first.
   The application never modifies project files, but do not point it at the whole C:\ drive or my personal folders.
7. Before installing, have me verify the installer checksum in PowerShell:
     cd $HOME\Downloads
     (Get-FileHash .\DialogueStudioOS-Setup.exe -Algorithm SHA256).Hash.ToLower()
     Get-Content .\SHA256SUMS.txt
   Stop if the hash does not exactly match the DialogueStudioOS-Setup.exe line.
8. If anything fails, stop, ask me for the exact error text, and suggest only safe, reversible checks
   (e.g. "DialogueStudioOS-Server.exe --status", reading the log in C:\ProgramData\DialogueStudioOS\logs).
9. Do not claim something worked unless I confirmed it on screen. At the end, write a short installation report:
   what was installed, the version shown, the data folder location, whether LAN is off/on, where backups go,
   whether a test backup was created and verified, and anything that was skipped or failed.

Remind me that this is a pilot release: keep using our existing office systems in parallel until we are confident,
and make sure backups go to a second disk or NAS.

Here is the guide:
<paste AI-INSTALLATION-GUIDE.md here>
```

## Notes for the administrator

* Only people with access to the private repository can download the files. Do not re-host the installer publicly.
* From 0.1.1 the checksum file uses LF line endings (`shasum -a 256 -c SHA256SUMS.txt` works on macOS/Linux). For 0.1.0 use `tr -d '\r' < SHA256SUMS.txt | shasum -a 256 -c -`.
* After installation, the first-run wizard asks **you** to create the Super Administrator account. Choose a strong password and keep it in your password manager.
