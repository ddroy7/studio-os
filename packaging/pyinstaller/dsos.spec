# PyInstaller spec — builds two executables in one folder (onedir):
#   DialogueStudioOS-Server.exe  (FastAPI server; console build, started hidden by the launcher)
#   DialogueStudioOS.exe         (control panel / tray launcher)
# Build:  pyinstaller packaging/pyinstaller/dsos.spec --noconfirm   (run from the repository root,
#         after `npm run build` in frontend/ so frontend/dist exists)
# -*- mode: python ; coding: utf-8 -*-
import os
from PyInstaller.utils.hooks import collect_submodules

ROOT = os.path.abspath(os.path.join(SPECPATH, "..", ".."))
datas = [
    (os.path.join(ROOT, "frontend", "dist"), os.path.join("frontend", "dist")),
    (os.path.join(ROOT, "backend", "migrations"), os.path.join("backend", "migrations")),
    (os.path.join(ROOT, "backend", "alembic.ini"), "backend"),
    (os.path.join(ROOT, "demo-storage"), "demo-storage"),
    (os.path.join(ROOT, "docs"), "docs"),
]
brand = os.path.join(ROOT, "brand")
if os.path.isdir(brand):
    datas.append((brand, "brand"))

hidden = (collect_submodules("app") + collect_submodules("uvicorn") + collect_submodules("alembic")
          + ["argon2", "watchdog.observers", "openpyxl", "fpdf", "tzdata"])

server = Analysis([os.path.join(ROOT, "packaging", "pyinstaller", "server_entry.py")],
                  pathex=[os.path.join(ROOT, "backend")], datas=datas, hiddenimports=hidden,
                  excludes=["tkinter", "pytest"], noarchive=False)
launcher = Analysis([os.path.join(ROOT, "packaging", "launcher", "dsos_launcher.py")],
                    pathex=[], datas=[], hiddenimports=["pystray._win32"] if os.name == "nt" else [],
                    excludes=["pytest"], noarchive=False)

server_pyz = PYZ(server.pure)
launcher_pyz = PYZ(launcher.pure)
icon = os.path.join(ROOT, "packaging", "windows", "dsos.ico")
icon = icon if os.path.exists(icon) else None

server_exe = EXE(server_pyz, server.scripts, [], exclude_binaries=True, name="DialogueStudioOS-Server",
                 console=True, icon=icon)
launcher_exe = EXE(launcher_pyz, launcher.scripts, [], exclude_binaries=True, name="DialogueStudioOS",
                   console=False, icon=icon)
coll = COLLECT(server_exe, server.binaries, server.datas, launcher_exe, launcher.binaries, launcher.datas,
               name="DialogueStudioOS")
