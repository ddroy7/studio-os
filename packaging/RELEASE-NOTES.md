# Dialogue Studio OS {{VERSION}} — pilot release

**Pilot release for evaluation on one office Windows PC.** Not yet recommended as the only system of record. Keep existing project folders and processes running in parallel during the pilot.

## Downloads

| File | Use |
|---|---|
| `DialogueStudioOS-Setup.exe` | Standard install on the main office Windows PC (Windows 10/11, 64-bit). Data in `C:\ProgramData\DialogueStudioOS`. |
| `DialogueStudioOS-Portable.zip` | Evaluation without installing. Extract to a writable folder; data stays in its `data` subfolder. |
| `SHA256SUMS.txt` | Verify downloads: `Get-FileHash .\DialogueStudioOS-Setup.exe -Algorithm SHA256` must match. |
| `INSTALLATION-WINDOWS.md` | Full Windows installation guide. |

## Install (summary)

1. Verify the SHA-256 checksum of the installer against `SHA256SUMS.txt`.
2. Run `DialogueStudioOS-Setup.exe`. The build is **not code-signed**, so Windows SmartScreen may say "Windows protected your PC". If the checksum matched, click **More info → Run anyway**. Do not disable SmartScreen or antivirus.
3. Leave "office network" and "start with Windows" unticked for the first test.
4. When the installer finishes, the browser opens `http://127.0.0.1:8780`. Complete the first-run setup wizard. The office administrator types their own password; never share it with an AI assistant.
5. Follow `docs/AI-INSTALLATION-GUIDE.md` (in the repository and in the installed `docs` folder) for the post-install checklist.

## Known limitations of this pilot

- Not code-signed; SmartScreen warning expected.
- Office-network (LAN) access is off by default and has not been tested on a real office network.
- No email integration; transmittal delivery is recorded manually.
- Official branding not yet verified; neutral black-and-white placeholder is used.
- The installer was tested automatically on a GitHub-hosted Windows Server runner (silent install, start, health check, uninstall keeps data), not on an office PC.

Uninstalling never deletes the database, backups or any project folders.
