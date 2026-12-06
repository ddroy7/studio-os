from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Integer
from sqlalchemy.orm import Mapped, mapped_column


def utcnow() -> datetime:
    """Naive UTC timestamp (SQLite has no timezone type; API serializes with 'Z')."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class IdMixin:
    id: Mapped[int] = mapped_column(Integer, primary_key=True)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


class DemoMixin:
    """Rows created by the demonstration seed. Removed in bulk by 'Remove demo data'."""

    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
