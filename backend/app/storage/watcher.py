"""Watchdog-based incremental monitoring plus periodic reconciliation scans.

Filesystem events on network shares (SMB/NAS) are unreliable, so every root also gets a
reconciliation scan every ``scan_interval_minutes``. Roots marked ``use_watchdog=False`` rely
on reconciliation only.
"""
from __future__ import annotations

import logging
import os
import threading
import time

from sqlalchemy import select

from ..db import session_scope
from ..models import StorageRoot
from .paths import is_ignored
from .scanner import queue_scan, root_available, scan_root

log = logging.getLogger("studioos.watcher")

try:
    from watchdog.events import FileSystemEventHandler
    from watchdog.observers import Observer
except Exception:  # pragma: no cover
    Observer = None  # type: ignore
    FileSystemEventHandler = object  # type: ignore


class _Handler(FileSystemEventHandler):  # type: ignore[misc]
    def __init__(self, manager: "WatchManager", root_id: int, root_path: str):
        self.m, self.root_id, self.root_path = manager, root_id, os.path.realpath(root_path)

    def _rel_dir(self, path: str) -> str | None:
        real = os.path.realpath(os.path.dirname(path))
        if not (real == self.root_path or real.startswith(self.root_path + os.sep)):
            return None
        rel = os.path.relpath(real, self.root_path)
        return "" if rel == "." else rel.replace(os.sep, "/")

    def on_any_event(self, event):  # noqa: D401
        if getattr(event, "event_type", "") in ("opened", "closed_no_write"):
            return
        paths = [event.src_path]
        dest = getattr(event, "dest_path", "")
        if dest:
            paths.append(dest)
        if all(is_ignored(os.path.basename(str(p))) for p in paths):
            return
        dirs = [self._rel_dir(str(p)) for p in paths]
        dirs = [d for d in dirs if d is not None]
        if not dirs:
            return
        if len(dirs) == 2 and dirs[0] != dirs[1]:
            # moved across folders: scan the common parent so the move is detected as one record
            a, b = dirs[0].split("/"), dirs[1].split("/")
            common = []
            for x, y in zip(a, b):
                if x != y:
                    break
                common.append(x)
            dirs = ["/".join(common)]
        for d in dirs:
            self.m.mark_dirty(self.root_id, d)


class WatchManager:
    def __init__(self, debounce_seconds: float = 2.0):
        self.debounce = debounce_seconds
        self._observers: dict[int, object] = {}
        self._dirty: dict[int, dict[str, float]] = {}
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._last_reconcile: dict[int, float] = {}

    # events -------------------------------------------------------------
    def mark_dirty(self, root_id: int, rel_dir: str) -> None:
        with self._lock:
            self._dirty.setdefault(root_id, {})[rel_dir] = time.monotonic()

    def _flush_dirty(self) -> None:
        now = time.monotonic()
        todo: list[tuple[int, str]] = []
        with self._lock:
            for root_id, dirs in list(self._dirty.items()):
                ready = [d for d, t in dirs.items() if now - t >= self.debounce]
                # collapse nested dirs: scanning a parent covers its children
                ready.sort(key=len)
                chosen: list[str] = []
                for d in ready:
                    if not any(d == c or d.startswith(c + "/") or c == "" for c in chosen):
                        chosen.append(d)
                for d in ready:
                    dirs.pop(d, None)
                todo.extend((root_id, d) for d in chosen)
        for root_id, d in todo:
            queue_scan(root_id, "incremental", d)

    # lifecycle ------------------------------------------------------------
    def sync_observers(self) -> None:
        if Observer is None:
            return
        with session_scope() as db:
            roots = [(r.id, r.path, r.monitoring and r.use_watchdog and r.status != "disabled")
                     for r in db.execute(select(StorageRoot)).scalars()]
        wanted = {rid: path for rid, path, on in roots if on and root_available(path)}
        for rid in list(self._observers):
            if rid not in wanted:
                self._stop_observer(rid)
        for rid, path in wanted.items():
            if rid not in self._observers:
                try:
                    obs = Observer()
                    obs.schedule(_Handler(self, rid, path), path, recursive=True)
                    obs.daemon = True
                    obs.start()
                    self._observers[rid] = obs
                    log.info("watching root %s at %s", rid, path)
                except Exception as exc:  # pragma: no cover
                    log.warning("cannot watch %s: %s", path, exc)

    def _stop_observer(self, rid: int) -> None:
        obs = self._observers.pop(rid, None)
        if obs is not None:
            try:
                obs.stop()  # type: ignore[attr-defined]
                obs.join(timeout=3)  # type: ignore[attr-defined]
            except Exception:
                pass

    def _reconcile_due(self) -> None:
        now = time.monotonic()
        with session_scope() as db:
            roots = [(r.id, r.monitoring, r.scan_interval_minutes, r.status) for r in db.execute(select(StorageRoot)).scalars()]
        for rid, monitoring, interval, status in roots:
            if not monitoring or status == "disabled":
                continue
            last = self._last_reconcile.get(rid)
            if last is None:
                self._last_reconcile[rid] = now
                continue
            if now - last >= max(1, interval) * 60:
                self._last_reconcile[rid] = now
                queue_scan(rid, "reconcile")

    def _loop(self) -> None:
        tick = 0
        while not self._stop.is_set():
            try:
                self._flush_dirty()
                if tick % 30 == 0:
                    self.sync_observers()
                    self._reconcile_due()
            except Exception:  # pragma: no cover
                log.exception("watch loop error")
            tick += 1
            self._stop.wait(1.0)

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, name="studioos-watch", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        for rid in list(self._observers):
            self._stop_observer(rid)


watch_manager = WatchManager()


def scan_now(root_id: int, sub: str = "") -> dict:
    return scan_root(root_id, "full" if not sub else "incremental", sub)
