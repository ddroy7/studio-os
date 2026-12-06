"""Storage roots, folder mappings, file index, versions, permissions, drawings."""
from __future__ import annotations

from datetime import date, datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..db import Base
from .base import DemoMixin, IdMixin, TimestampMixin, utcnow


class StorageRoot(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "storage_roots"
    name: Mapped[str] = mapped_column(String(160))
    path: Mapped[str] = mapped_column(Text)  # absolute path or UNC path as seen by the server OS
    kind: Mapped[str] = mapped_column(String(20), default="local")  # local|external|network|nas
    monitoring: Mapped[bool] = mapped_column(Boolean, default=True)
    use_watchdog: Mapped[bool] = mapped_column(Boolean, default=True)  # network shares: reconciliation scans instead
    scan_interval_minutes: Mapped[int] = mapped_column(Integer, default=30)
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending|online|scanning|disconnected|error|disabled
    status_message: Mapped[str] = mapped_column(Text, default="")
    last_scan_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    file_count: Mapped[int] = mapped_column(Integer, default=0)
    excluded_patterns: Mapped[list] = mapped_column(JSON, default=list)  # glob-ish relative path prefixes
    hash_max_mb: Mapped[int] = mapped_column(Integer, default=64)  # hash files up to this size during scans


class ProjectFolderMapping(Base, IdMixin, TimestampMixin):
    __tablename__ = "project_folder_mappings"
    __table_args__ = (UniqueConstraint("storage_root_id", "rel_path"),)
    storage_root_id: Mapped[int] = mapped_column(ForeignKey("storage_roots.id", ondelete="CASCADE"), index=True)
    rel_path: Mapped[str] = mapped_column(Text)  # folder relative to root, "/" separators
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    suggested_project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    confidence: Mapped[float] = mapped_column(Float, default=0)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending|suggested|approved|rejected|excluded
    decided_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    decided_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class MappingHistory(Base, IdMixin):
    __tablename__ = "mapping_history"
    mapping_id: Mapped[int] = mapped_column(ForeignKey("project_folder_mappings.id", ondelete="CASCADE"), index=True)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action: Mapped[str] = mapped_column(String(30))
    old_project_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    new_project_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    note: Mapped[str] = mapped_column(Text, default="")


class FileRecord(Base, IdMixin, DemoMixin):
    """One indexed file or folder. The source file is never moved, renamed or modified."""

    __tablename__ = "file_records"
    __table_args__ = (
        UniqueConstraint("storage_root_id", "rel_path", name="uq_file_root_path"),
        Index("ix_file_parent", "storage_root_id", "parent_path"),
    )
    storage_root_id: Mapped[int] = mapped_column(ForeignKey("storage_roots.id", ondelete="CASCADE"), index=True)
    rel_path: Mapped[str] = mapped_column(Text)  # "/" separators, no leading slash
    parent_path: Mapped[str] = mapped_column(Text, default="")
    name: Mapped[str] = mapped_column(String(500), index=True)
    is_dir: Mapped[bool] = mapped_column(Boolean, default=False)
    extension: Mapped[str] = mapped_column(String(20), default="", index=True)
    category: Mapped[str] = mapped_column(String(20), default="other", index=True)
    size: Mapped[int] = mapped_column(Integer, default=0)
    created_fs: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    modified_fs: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, index=True)
    discovered_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_change: Mapped[str] = mapped_column(String(20), default="new")  # new|modified|renamed|moved|missing|restored
    status: Mapped[str] = mapped_column(String(20), default="active", index=True)  # active|missing|unavailable
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    detected_revision: Mapped[str] = mapped_column(String(20), default="")
    content_hash: Mapped[str] = mapped_column(String(64), default="", index=True)
    review_status: Mapped[str] = mapped_column(String(20), default="")  # ""|for_review|approved
    previous_path: Mapped[str] = mapped_column(Text, default="")


class FileVersion(Base, IdMixin):
    """Application-managed copies: uploaded new versions and immutable issued snapshots."""

    __tablename__ = "file_versions"
    file_id: Mapped[int] = mapped_column(ForeignKey("file_records.id", ondelete="CASCADE"), index=True)
    version_no: Mapped[int] = mapped_column(Integer)
    label: Mapped[str] = mapped_column(String(40), default="")  # e.g. R02
    kind: Mapped[str] = mapped_column(String(20), default="upload")  # source|upload|snapshot
    stored_path: Mapped[str] = mapped_column(Text, default="")  # relative to data dir; "" for 'source' (points at source file state)
    original_name: Mapped[str] = mapped_column(String(500), default="")
    size: Mapped[int] = mapped_column(Integer, default=0)
    sha256: Mapped[str] = mapped_column(String(64), default="")
    source_mtime: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    immutable: Mapped[bool] = mapped_column(Boolean, default=False)


class FilePermission(Base, IdMixin):
    """Grant or explicit restriction on a file or a folder (folder grants inherit downwards).

    target: storage_root_id + rel_path (a folder path or file path). principal_type:
    user|project_role|project_team|department|role. 'deny' rows override all grants.
    """

    __tablename__ = "file_permissions"
    storage_root_id: Mapped[int] = mapped_column(ForeignKey("storage_roots.id", ondelete="CASCADE"), index=True)
    rel_path: Mapped[str] = mapped_column(Text, default="")  # "" = whole root
    is_folder: Mapped[bool] = mapped_column(Boolean, default=True)
    principal_type: Mapped[str] = mapped_column(String(20))
    principal_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)  # user id, project id, department id
    principal_value: Mapped[str] = mapped_column(String(40), default="")  # project role name for project_role
    actions: Mapped[list] = mapped_column(JSON, default=list)  # view, preview, download, upload, revise, share, approve, manage
    effect: Mapped[str] = mapped_column(String(8), default="allow")  # allow|deny
    granted_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    granted_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    note: Mapped[str] = mapped_column(Text, default="")


class AccessRequest(Base, IdMixin):
    __tablename__ = "access_requests"
    file_id: Mapped[int] = mapped_column(ForeignKey("file_records.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    actions: Mapped[list] = mapped_column(JSON, default=list)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(12), default="pending")
    decided_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class FileAccessLog(Base, IdMixin):
    """Explicit file actions only (preview/download/share). Not a productivity metric."""

    __tablename__ = "file_access_log"
    file_id: Mapped[int] = mapped_column(ForeignKey("file_records.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action: Mapped[str] = mapped_column(String(20))
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class FileComment(Base, IdMixin):
    __tablename__ = "file_comments"
    file_id: Mapped[int] = mapped_column(ForeignKey("file_records.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class FileFavorite(Base):
    __tablename__ = "file_favorites"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    file_id: Mapped[int] = mapped_column(ForeignKey("file_records.id", ondelete="CASCADE"), primary_key=True)


class FileScanJob(Base, IdMixin):
    __tablename__ = "file_scan_jobs"
    storage_root_id: Mapped[int] = mapped_column(ForeignKey("storage_roots.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20), default="full")  # full|incremental|reconcile
    status: Mapped[str] = mapped_column(String(20), default="queued")  # queued|running|done|failed|disconnected
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    stats: Mapped[dict] = mapped_column(JSON, default=dict)
    message: Mapped[str] = mapped_column(Text, default="")


class Drawing(Base, IdMixin, TimestampMixin):
    __tablename__ = "drawing_register"
    __table_args__ = (UniqueConstraint("project_id", "drawing_number"),)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    drawing_number: Mapped[str] = mapped_column(String(60))
    title: Mapped[str] = mapped_column(String(255))
    discipline: Mapped[str] = mapped_column(String(20), default="architectural")
    phase: Mapped[str] = mapped_column(String(120), default="")
    current_revision: Mapped[str] = mapped_column(String(20), default="")
    prepared_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    checked_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    issue_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    issue_purpose: Mapped[str] = mapped_column(String(40), default="")
    file_id: Mapped[Optional[int]] = mapped_column(ForeignKey("file_records.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="wip")  # wip|shared|under_review|approved|issued|superseded|archived
    related_task_ids: Mapped[list] = mapped_column(JSON, default=list)


class DrawingRevision(Base, IdMixin):
    """Append-only revision / issue history. Issued rows reference an immutable snapshot."""

    __tablename__ = "drawing_revisions"
    drawing_id: Mapped[int] = mapped_column(ForeignKey("drawing_register.id", ondelete="CASCADE"), index=True)
    revision: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(24))
    file_id: Mapped[Optional[int]] = mapped_column(ForeignKey("file_records.id", ondelete="SET NULL"), nullable=True)
    file_version_id: Mapped[Optional[int]] = mapped_column(ForeignKey("file_versions.id", ondelete="SET NULL"), nullable=True)
    sha256: Mapped[str] = mapped_column(String(64), default="")
    issue_purpose: Mapped[str] = mapped_column(String(40), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
