"""Shared imports and helpers for routers."""
from __future__ import annotations

from typing import Any, Iterable

from fastapi import Depends, HTTPException, Request  # noqa: F401
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session  # noqa: F401

from ..db import get_db  # noqa: F401
from ..security.auth import Principal, current_principal, require, require_any  # noqa: F401
from ..services.common import audit, iso, notify, row_dict, user_brief, user_label  # noqa: F401


class In(BaseModel):
    """Base input model: unknown fields are rejected."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def apply(obj: Any, data: dict, fields: Iterable[str] | None = None) -> list[str]:
    changed = []
    allowed = set(fields) if fields is not None else None
    for k, v in data.items():
        if allowed is not None and k not in allowed:
            continue
        if not hasattr(obj, k):
            continue
        if getattr(obj, k) != v:
            setattr(obj, k, v)
            changed.append(k)
    return changed


def get_or_404(db: Session, model, id_: int, what: str = "Record"):
    obj = db.get(model, id_)
    if obj is None:
        raise HTTPException(404, f"{what} not found")
    return obj


def client_ip(request: Request) -> str:
    return request.client.host if request.client else ""
