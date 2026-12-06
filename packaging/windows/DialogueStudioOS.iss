; Inno Setup 6 script for Dialogue Studio OS
; Build (on Windows, after PyInstaller produced dist\DialogueStudioOS):
;   iscc /DAppVersion=0.1.1 packaging\windows\DialogueStudioOS.iss
; Output: dist\installer\DialogueStudioOS-Setup.exe
;
; Principles:
;  * Program files go to Program Files; office data goes to %ProgramData%\DialogueStudioOS.
;  * The uninstaller NEVER deletes the data folder, database, backups or any project files.
;  * No firewall, Defender, SmartScreen or UAC setting is changed. The optional firewall task
;    is unchecked by default and only allows the app's port on the Private network profile.
;  * No services are installed; "Start with Windows" uses a per-machine Startup shortcut.
;  * The installer is not code-signed unless a certificate is configured in CI (see docs/WINDOWS-INSTALLATION.md).

#ifndef AppVersion
  #define AppVersion "0.1.1"
#endif
#define AppName "Dialogue Studio OS"
#define AppPublisher "Dialogue Studio"
#define Port "8780"

[Setup]
AppId={{6F1C3C2E-7E3A-4F4B-9C8D-2B1D5A0E9A11}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\DialogueStudioOS
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
OutputDir=..\..\dist\installer
OutputBaseFilename=DialogueStudioOS-Setup
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
WizardStyle=modern
UninstallDisplayName={#AppName}
UninstallDisplayIcon={app}\DialogueStudioOS.exe
CloseApplications=yes
SetupLogging=yes
#ifexist "dsos.ico"
SetupIconFile=dsos.ico
#endif

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"
Name: "autostart"; Description: "Start the server automatically when Windows starts (main office computer)"; GroupDescription: "Server:"; Flags: unchecked
Name: "firewall"; Description: "Allow office-network access on the PRIVATE network profile only (port {#Port}). LAN access must still be enabled inside the app."; GroupDescription: "Network (optional):"; Flags: unchecked

[Dirs]
Name: "{commonappdata}\DialogueStudioOS"; Permissions: users-modify; Flags: uninsneveruninstall
Name: "{commonappdata}\DialogueStudioOS\backups"; Flags: uninsneveruninstall
Name: "{commonappdata}\DialogueStudioOS\logs"; Flags: uninsneveruninstall

[Files]
Source: "..\..\dist\DialogueStudioOS\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\..\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\docs\*"; DestDir: "{app}\docs"; Flags: ignoreversion recursesubdirs

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\DialogueStudioOS.exe"
Name: "{group}\Open in browser"; Filename: "http://127.0.0.1:{#Port}"
Name: "{group}\Data folder"; Filename: "{commonappdata}\DialogueStudioOS"
Name: "{group}\Documentation"; Filename: "{app}\docs"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\DialogueStudioOS.exe"; Tasks: desktopicon
Name: "{commonstartup}\{#AppName} Server"; Filename: "{app}\DialogueStudioOS.exe"; Parameters: "--start"; Tasks: autostart

[Run]
; Migrate (takes a verified pre-update backup automatically when the schema changes). Never resets data.
Filename: "{app}\DialogueStudioOS-Server.exe"; Parameters: "--migrate-only"; StatusMsg: "Preparing the database (existing data is preserved)..."; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""Dialogue Studio OS"" dir=in action=allow protocol=TCP localport={#Port} profile=private"; Flags: runhidden; Tasks: firewall
Filename: "{app}\DialogueStudioOS.exe"; Parameters: "--start --open"; Description: "Start Dialogue Studio OS now"; Flags: postinstall nowait skipifsilent runasoriginaluser

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/IM DialogueStudioOS-Server.exe /F"; Flags: runhidden; RunOnceId: "StopServer"
Filename: "{sys}\taskkill.exe"; Parameters: "/IM DialogueStudioOS.exe /F"; Flags: runhidden; RunOnceId: "StopLauncher"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Dialogue Studio OS"""; Flags: runhidden; RunOnceId: "RemoveFirewall"

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
    MsgBox('Dialogue Studio OS was removed.' + #13#10 + #13#10 +
           'Your office data (database, backups, uploads, issued documents and logs) was NOT deleted and remains in:' + #13#10 +
           ExpandConstant('{commonappdata}\DialogueStudioOS') + #13#10 + #13#10 +
           'Original project folders were never modified by this software. Delete the data folder manually only after confirming you have a backup.',
           mbInformation, MB_OK);
end;
