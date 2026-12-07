"""Background housekeeping: deadline notifications, unacknowledged transfers, daily backups."""
from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta

from sqlalchemy import select

from ..db import session_scope
from ..models import FileTransfer, Task, TaskAssignee, TransferRecipient, utcnow
from .common import get_setting, notify, office_today, office_tz, set_setting

log = logging.getLogger("studioos.scheduler")


def run_deadline_checks() -> int:
    n = 0
    with session_scope() as db:
        today = office_today(db)
        warn = int(get_setting(db, "deadline_warning_days") or 2)
        tasks = db.execute(select(Task).where(Task.deadline.is_not(None),
                                              Task.status.notin_(["completed", "cancelled", "approved"]))).scalars()
        for t in tasks:
            users = list(db.execute(select(TaskAssignee.user_id).where(TaskAssignee.task_id == t.id,
                                                                       TaskAssignee.active.is_(True))).scalars())
            if t.deadline < today:
                n += notify(db, users + ([t.assigned_by] if t.assigned_by else []), "overdue_task",
                            f"Overdue: {t.title}", f"Deadline was {t.deadline:%d %b %Y}", f"/tasks/{t.id}",
                            dedupe_key=f"overdue:{t.id}:{today}", critical=True)
            elif t.deadline <= today + timedelta(days=warn):
                n += notify(db, users, "upcoming_deadline", f"Due {t.deadline:%d %b}: {t.title}", "", f"/tasks/{t.id}",
                            dedupe_key=f"due:{t.id}:{t.deadline}")
        # transfers unacknowledged for > 24h
        cutoff = utcnow() - timedelta(hours=24)
        rows = db.execute(select(TransferRecipient, FileTransfer).join(FileTransfer, FileTransfer.id == TransferRecipient.transfer_id)
                          .where(FileTransfer.status == "sent", FileTransfer.ack_required.is_(True),
                                 TransferRecipient.acknowledged_at.is_(None), TransferRecipient.kind == "to",
                                 FileTransfer.sent_at < cutoff)).all()
        for rcpt, tr in rows:
            n += notify(db, [rcpt.user_id], "unacknowledged_transfer", f"Please acknowledge: {tr.subject}", "",
                        f"/transfers/{tr.id}", dedupe_key=f"unack:{tr.id}:{rcpt.user_id}:{today}")
    return n


def run_daily_backup_if_due() -> bool:
    from .backup import create_backup, rotate

    with session_scope() as db:
        cfg = dict(get_setting(db, "backup") or {})
        if not cfg.get("daily_enabled", True) or not get_setting(db, "setup_complete"):
            return False
        now = datetime.now(office_tz(db))
        hh, mm = (cfg.get("daily_time") or "02:00").split(":")
        due_today = now.replace(hour=int(hh), minute=int(mm), second=0, microsecond=0)
        if cfg.get("last_daily") == now.date().isoformat() or now < due_today:
            return False
        rec = create_backup(db, "scheduled")
        rotate(db, int(cfg.get("keep", 14)))
        cfg["last_daily"] = now.date().isoformat()
        set_setting(db, "backup", cfg)
        log.info("daily backup %s %s", rec.path, rec.status)
        return True


class Scheduler:
    def __init__(self, interval: float = 60.0):
        self.interval = interval
        self._stop = threading.Event()
        self._t: threading.Thread | None = None

    def _loop(self) -> None:
        tick = 0
        while not self._stop.is_set():
            try:
                run_daily_backup_if_due()
                if tick % 15 == 0:
                    run_deadline_checks()
            except Exception:  # pragma: no cover
                log.exception("scheduler error")
            tick += 1
            self._stop.wait(self.interval)

    def start(self) -> None:
        if self._t and self._t.is_alive():
            return
        self._stop.clear()
        self._t = threading.Thread(target=self._loop, daemon=True, name="studioos-scheduler")
        self._t.start()

    def stop(self) -> None:
        self._stop.set()


scheduler = Scheduler()
