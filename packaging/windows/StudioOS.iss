; Inno Setup 6 script for Studio OS (and branded editions of it)
; Build (on Windows, after PyInstaller produced dist\StudioOS):
;   iscc /DAppVersion=0.2.0 packaging\windows\StudioOS.iss
; Output: dist\installer\StudioOS-Setup.exe  (or <FileId>-Setup.exe for an edition)
;
; Principles:
;  * Program files go to Program Files; office data goes to %ProgramData%\StudioOS.
;  * The uninstaller NEVER deletes the data folder, database, backups or any project files.
;  * No firewall, Defender, SmartScreen or UAC setting is changed. The optional firewall task
;    is unchecked by default and only allows the app's port on the Private network profile.
;  * No services are installed; "Start with Windows" uses a per-machine Startup shortcut.
;  * The installer is not code-signed unless a certificate is configured in CI (see docs/WINDOWS-INSTALLATION.md).

;
; Branded editions: packaging/apply_edition.py writes ..\..\brand\edition\edition.iss (never committed),
; which overrides the names, folders, AppId and images below. Without it the neutral defaults apply.

#ifndef AppVersion
  #define AppVersion "0.2.0"
#endif
#ifexist "..\..\brand\edition\edition.iss"
  #include "..\..\brand\edition\edition.iss"
#endif
#ifndef AppName
  #define AppName "Studio OS"
#endif
#ifndef AppPublisher
  #define AppPublisher "Studio OS"
#endif
#ifndef FileId
  #define FileId "StudioOS"
#endif
#ifndef InstallFolder
  #define InstallFolder "StudioOS"
#endif
#ifndef DataFolder
  #define DataFolder "StudioOS"
#endif
#ifndef AppGuid
  #define AppGuid "{{6F1C3C2E-7E3A-4F4B-9C8D-2B1D5A0E9A11}"
#endif
#define Port "8780"

[Setup]
AppId={#AppGuid}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\{#InstallFolder}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
OutputDir=..\..\dist\installer
OutputBaseFilename={#FileId}-Setup
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
WizardStyle=modern
UninstallDisplayName={#AppName}
UninstallDisplayIcon={app}\{#FileId}.exe
CloseApplications=yes
SetupLogging=yes
#ifdef EditionIcon
SetupIconFile={#EditionIcon}
#else
  #ifexist "studioos.ico"
SetupIconFile=studioos.ico
  #endif
#endif
#ifdef WizardSmall
WizardSmallImageFile={#WizardSmall}
#endif
#ifdef WizardLarge
WizardImageFile={#WizardLarge}
#endif

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"
Name: "autostart"; Description: "Start the server automatically when Windows starts (main office computer)"; GroupDescription: "Server:"; Flags: unchecked
Name: "firewall"; Description: "Allow office-network access on the PRIVATE network profile only (port {#Port}). LAN access must still be enabled inside the app."; GroupDescription: "Network (optional):"; Flags: unchecked

[Dirs]
Name: "{commonappdata}\{#DataFolder}"; Permissions: users-modify; Flags: uninsneveruninstall
Name: "{commonappdata}\{#DataFolder}\backups"; Flags: uninsneveruninstall
Name: "{commonappdata}\{#DataFolder}\logs"; Flags: uninsneveruninstall

[Files]
Source: "..\..\dist\{#FileId}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\..\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\docs\*"; DestDir: "{app}\docs"; Flags: ignoreversion recursesubdirs
; Optional office demo pack delivered NEXT TO the installer (never inside it): copied to the data folder, where
; demo mode loads it instead of the built-in fictional demo. Skipped when absent; never overwrites an existing pack.
Source: "{src}\demo-pack\*"; DestDir: "{commonappdata}\{#DataFolder}\demo-pack"; Flags: external recursesubdirs createallsubdirs skipifsourcedoesntexist onlyifdoesntexist uninsneveruninstall

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#FileId}.exe"
Name: "{group}\Open in browser"; Filename: "http://127.0.0.1:{#Port}"
Name: "{group}\Data folder"; Filename: "{commonappdata}\{#DataFolder}"
Name: "{group}\Documentation"; Filename: "{app}\docs"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#FileId}.exe"; Tasks: desktopicon
Name: "{commonstartup}\{#AppName} Server"; Filename: "{app}\{#FileId}.exe"; Parameters: "--start"; Tasks: autostart

[Run]
; Migrate (takes a verified pre-update backup automatically when the schema changes). Never resets data.
Filename: "{app}\{#FileId}-Server.exe"; Parameters: "--migrate-only"; StatusMsg: "Preparing the database (existing data is preserved)..."; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""{#AppName}"" dir=in action=allow protocol=TCP localport={#Port} profile=private"; Flags: runhidden; Tasks: firewall
Filename: "{app}\{#FileId}.exe"; Parameters: "--start --open"; Description: "Start {#AppName} now"; Flags: postinstall nowait skipifsilent runasoriginaluser

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/IM {#FileId}-Server.exe /F"; Flags: runhidden; RunOnceId: "StopServer"
Filename: "{sys}\taskkill.exe"; Parameters: "/IM {#FileId}.exe /F"; Flags: runhidden; RunOnceId: "StopLauncher"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#AppName}"""; Flags: runhidden; RunOnceId: "RemoveFirewall"

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
    MsgBox('{#AppName} was removed.' + #13#10 + #13#10 +
           'Your office data (database, backups, uploads, issued documents and logs) was NOT deleted and remains in:' + #13#10 +
           ExpandConstant('{commonappdata}\{#DataFolder}') + #13#10 + #13#10 +
           'Original project folders were never modified by this software. Delete the data folder manually only after confirming you have a backup.',
           mbInformation, MB_OK);
end;
