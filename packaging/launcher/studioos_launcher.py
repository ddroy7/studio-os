"""Server control panel (Studio OS, or the edition name set at build time).

A small window (and, when the optional `pystray` package is bundled, a notification-area icon) to:
open the app, start / stop / restart the server, show status and address, copy the URL,
create a backup, open the data / logs folder, write a diagnostics report and show the version.

It never deletes data, never changes firewall or security settings, and never downloads updates.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
import tkinter as tk
import urllib.request
import webbrowser
from pathlib import Path
from tkinter import messagebox, ttk

FROZEN = getattr(sys, "frozen", False)
HERE = Path(sys.executable).resolve().parent if FROZEN else Path(__file__).resolve().parents[2]
NO_WINDOW = 0x08000000 if os.name == "nt" else 0  # CREATE_NO_WINDOW
BUNDLE = Path(getattr(sys, "_MEIPASS", HERE)) if FROZEN else HERE


def load_edition() -> dict:
    """Optional build-time branding (brand/edition/edition.json, see packaging/apply_edition.py)."""
    ed = {"app_name": "Studio OS", "tagline": "People. Projects. Files.", "file_id": "StudioOS", "logo": "", "brand": {}}
    try:
        raw = json.loads((BUNDLE / "brand" / "edition" / "edition.json").read_text("utf-8"))
        ed.update({k: v for k, v in raw.items() if k in ed and v})
    except (OSError, ValueError):
        pass
    return ed


EDITION = load_edition()
APP = EDITION["app_name"]
SERVER_EXE = EDITION["file_id"] + "-Server"


def server_cmd(*args: str) -> list[str]:
    if FROZEN:
        exe = HERE / (SERVER_EXE + ".exe" if os.name == "nt" else SERVER_EXE)
        return [str(exe), *args]
    py = HERE / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    return [str(py), "-m", "app.server", *args]


def server_cwd() -> str:
    return str(HERE if FROZEN else HERE / "backend")


def run_cli(*args: str, timeout: int = 120) -> tuple[int, str]:
    r = subprocess.run(server_cmd(*args), cwd=server_cwd(), capture_output=True, text=True, timeout=timeout,
                       creationflags=NO_WINDOW)
    return r.returncode, (r.stdout + r.stderr).strip()


def status() -> dict:
    try:
        code, out = run_cli("--status", timeout=15)
        return json.loads(out[out.index("{"):])
    except Exception as exc:  # pragma: no cover - UI feedback only
        return {"running": False, "error": str(exc)}


class Launcher:
    def __init__(self) -> None:
        self.root = tk.Tk()
        self.root.title(APP)
        ico = BUNDLE / "brand" / "edition" / "app.ico"
        if os.name == "nt" and ico.is_file():
            try:
                self.root.iconbitmap(default=str(ico))
            except tk.TclError:
                pass
        self.root.geometry("440x360")
        self.root.resizable(False, False)
        self.state: dict = {}
        f = ttk.Frame(self.root, padding=16)
        f.pack(fill="both", expand=True)
        ttk.Label(f, text=APP, font=("Segoe UI", 15, "bold")).pack(anchor="w")
        ttk.Label(f, text=EDITION["tagline"] or "People. Projects. Files.", foreground="#5A5A5A").pack(anchor="w", pady=(0, 12))
        self.status_var = tk.StringVar(value="Checking…")
        self.url_var = tk.StringVar(value="")
        ttk.Label(f, textvariable=self.status_var, font=("Segoe UI", 10, "bold")).pack(anchor="w")
        ttk.Label(f, textvariable=self.url_var).pack(anchor="w", pady=(0, 12))
        grid = ttk.Frame(f)
        grid.pack(fill="x")
        buttons = [(f"Open {APP}", self.open_app), ("Copy address", self.copy_url),
                   ("Start server", self.start), ("Stop server", self.stop),
                   ("Restart server", self.restart), ("Back up now", self.backup),
                   ("Open data folder", self.open_data), ("Diagnostics report", self.diagnostics)]
        for i, (label, cmd) in enumerate(buttons):
            ttk.Button(grid, text=label, command=cmd).grid(row=i // 2, column=i % 2, sticky="ew", padx=3, pady=3)
        grid.columnconfigure(0, weight=1)
        grid.columnconfigure(1, weight=1)
        self.version_var = tk.StringVar(value="")
        ttk.Label(f, textvariable=self.version_var, foreground="#5A5A5A").pack(anchor="w", pady=(12, 0))
        self.root.protocol("WM_DELETE_WINDOW", self.hide_or_quit)
        self.tray = None
        self.refresh()

    # ------------------------------------------------------------------ helpers
    def bg(self, fn, done=None):
        def work():
            res = fn()
            self.root.after(0, lambda: (done(res) if done else None, self.refresh()))
        threading.Thread(target=work, daemon=True).start()

    def refresh(self) -> None:
        def got(st):
            self.state = st
            if st.get("running"):
                self.status_var.set("● Server running" + (" — office network enabled" if st.get("lan_enabled") else " — this computer only"))
            else:
                self.status_var.set("○ Server stopped")
            self.url_var.set(st.get("url", ""))
            self.version_var.set(f"Version {st.get('version', '?')} · data: {st.get('data_dir', '?')}")
        threading.Thread(target=lambda: self.root.after(0, got, status()), daemon=True).start()

    # ------------------------------------------------------------------ actions
    def open_app(self) -> None:
        if not self.state.get("running"):
            self.start(then_open=True)
            return
        webbrowser.open(self.state.get("url", "http://127.0.0.1:8780"))

    def copy_url(self) -> None:
        self.root.clipboard_clear()
        self.root.clipboard_append(self.state.get("url", "http://127.0.0.1:8780"))

    def start(self, then_open: bool = False) -> None:
        def go():
            if status().get("running"):
                return True
            subprocess.Popen(server_cmd(), cwd=server_cwd(), creationflags=NO_WINDOW,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)
            for _ in range(60):
                time.sleep(0.5)
                if status().get("running"):
                    return True
            return False

        def done(ok):
            if not ok:
                messagebox.showerror(APP, "The server did not start. Check the logs folder.")
            elif then_open:
                webbrowser.open(status().get("url", "http://127.0.0.1:8780"))
        self.status_var.set("Starting…")
        self.bg(go, done)

    def stop(self) -> None:
        def go():
            pid = status().get("pid")
            if not pid:
                return
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], creationflags=NO_WINDOW, capture_output=True)
            else:
                os.kill(int(pid), 15)
            for _ in range(20):
                time.sleep(0.5)
                if not status().get("running"):
                    return
        self.status_var.set("Stopping…")
        self.bg(go)

    def restart(self) -> None:
        self.status_var.set("Restarting…")
        threading.Thread(target=lambda: (self._stop_sync(), self.root.after(0, self.start)), daemon=True).start()

    def _stop_sync(self) -> None:
        pid = status().get("pid")
        if pid:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], creationflags=NO_WINDOW, capture_output=True)
            else:
                os.kill(int(pid), 15)
            for _ in range(20):
                time.sleep(0.5)
                if not status().get("running"):
                    break

    def backup(self) -> None:
        self.bg(lambda: run_cli("--backup", timeout=600),
                lambda r: messagebox.showinfo("Backup", r[1] or ("Backup complete" if r[0] == 0 else "Backup failed")))

    def open_data(self) -> None:
        path = self.state.get("data_dir")
        if path and os.path.isdir(path):
            if os.name == "nt":
                os.startfile(path)  # noqa: S606 - opens Explorer on our own data folder
            else:
                subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", path])

    def diagnostics(self) -> None:
        def go():
            st = status()
            report = {"launcher": {"frozen": FROZEN, "platform": sys.platform, "python": sys.version.split()[0]}, "status": st}
            if st.get("running"):
                try:
                    with urllib.request.urlopen(st["url"] + "/api/health", timeout=3) as r:  # noqa: S310 - localhost
                        report["health"] = json.load(r)
                except Exception as exc:
                    report["health_error"] = str(exc)
            out = Path(st.get("data_dir", ".")) / "logs" / f"diagnostics-{time.strftime('%Y%m%d-%H%M%S')}.json"
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(json.dumps(report, indent=2))  # contains no passwords or database contents
            return str(out)
        self.bg(go, lambda p: messagebox.showinfo("Diagnostics", f"Report written to:\n{p}"))

    # ------------------------------------------------------------------ tray
    def hide_or_quit(self) -> None:
        if self.tray is not None:
            self.root.withdraw()
        else:
            self.root.destroy()

    def setup_tray(self) -> None:
        try:
            import pystray  # optional
            from PIL import Image, ImageDraw
        except Exception:
            return
        img = None
        if EDITION.get("logo"):
            try:
                img = Image.open(BUNDLE / "brand" / "edition" / EDITION["logo"]).convert("RGBA").resize((64, 64))
            except Exception:
                img = None
        if img is None:
            img = Image.new("RGB", (64, 64), (EDITION.get("brand") or {}).get("primary") or "#1F1F1F")
            d = ImageDraw.Draw(img)
            d.text((14, 22), "".join(w[0] for w in APP.split()[:2]).upper() or "SO", fill="white")
        menu = pystray.Menu(
            pystray.MenuItem(f"Open {APP}", lambda: self.root.after(0, self.open_app), default=True),
            pystray.MenuItem("Show control panel", lambda: self.root.after(0, self.root.deiconify)),
            pystray.MenuItem("Start server", lambda: self.root.after(0, self.start)),
            pystray.MenuItem("Stop server", lambda: self.root.after(0, self.stop)),
            pystray.MenuItem("Back up now", lambda: self.root.after(0, self.backup)),
            pystray.MenuItem("Quit control panel (server keeps running)", lambda: (self.tray.stop(), self.root.after(0, self.root.destroy))),
        )
        self.tray = pystray.Icon(EDITION["file_id"].lower(), img, APP, menu)
        threading.Thread(target=self.tray.run, daemon=True).start()

    def run(self) -> None:
        self.setup_tray()
        if "--start" in sys.argv:
            self.start(then_open="--open" in sys.argv)
        self.root.mainloop()


if __name__ == "__main__":
    Launcher().run()
