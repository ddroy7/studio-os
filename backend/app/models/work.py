"""Tasks, HR (attendance, leave, timesheets), meetings, site, RFIs, materials."""
from __future__ import annotations

from datetime import date, datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..db import Base
from .base import DemoMixin, IdMixin, TimestampMixin, utcnow

TASK_STATUSES = ["todo", "in_progress", "blocked", "submitted", "revision_required", "approved", "completed", "cancelled"]


class Task(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "tasks"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    phase_id: Mapped[Optional[int]] = mapped_column(ForeignKey("project_phases.id", ondelete="SET NULL"), nullable=True)
    parent_id: Mapped[Optional[int]] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), nullable=True)
    title: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text, default="")
    assigned_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reviewer_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    priority: Mapped[str] = mapped_column(String(10), default="normal")  # low|normal|high|urgent
    status: Mapped[str] = mapped_column(String(24), default="todo", index=True)
    start_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    deadline: Mapped[Optional[date]] = mapped_column(Date, nullable=True, index=True)
    estimated_hours: Mapped[float] = mapped_column(Float, default=0)
    progress: Mapped[int] = mapped_column(Integer, default=0)
    checklist: Mapped[list] = mapped_column(JSON, default=list)  # [{"text":..., "done":bool}]
    recurrence: Mapped[str] = mapped_column(String(20), default="")  # ""|daily|weekly|monthly
    related_drawing_ids: Mapped[list] = mapped_column(JSON, default=list)
    source: Mapped[str] = mapped_column(String(60), default="")  # e.g. meeting:12, site_issue:4
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    assignees: Mapped[list["TaskAssignee"]] = relationship(cascade="all, delete-orphan")


class TaskAssignee(Base, IdMixin):
    """Assignment history: reassignment deactivates the row instead of deleting it."""

    __tablename__ = "task_assignees"
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    assigned_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    assigned_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    unassigned_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class TaskDependency(Base):
    __tablename__ = "task_dependencies"
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True)
    depends_on_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True)


class TaskAttachment(Base, IdMixin):
    """A file attached to a task. Assignees of the task get view/preview/download on it."""

    __tablename__ = "task_attachments"
    __table_args__ = (UniqueConstraint("task_id", "file_id"),)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    file_id: Mapped[int] = mapped_column(ForeignKey("file_records.id", ondelete="CASCADE"), index=True)
    added_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    added_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    grants_access: Mapped[bool] = mapped_column(Boolean, default=True)


class TaskComment(Base, IdMixin):
    __tablename__ = "task_comments"
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class TaskReview(Base, IdMixin):
    """Submission and review history. kind=submission|revision_required|approved|reassigned."""

    __tablename__ = "task_reviews"
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(24))
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    comments: Mapped[str] = mapped_column(Text, default="")
    file_id: Mapped[Optional[int]] = mapped_column(ForeignKey("file_records.id", ondelete="SET NULL"), nullable=True)
    file_version_id: Mapped[Optional[int]] = mapped_column(ForeignKey("file_versions.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class TimeEntry(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "timesheets"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True)
    task_id: Mapped[Optional[int]] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True, index=True)
    work_date: Mapped[date] = mapped_column(Date, index=True)
    hours: Mapped[float] = mapped_column(Float)
    billable: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(12), default="draft")  # draft|submitted|approved|rejected
    approved_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    timer_started_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class Attendance(Base, IdMixin, DemoMixin):
    __tablename__ = "attendance"
    __table_args__ = (UniqueConstraint("user_id", "work_date"),)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    work_date: Mapped[date] = mapped_column(Date, index=True)
    check_in: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    check_out: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    mode: Mapped[str] = mapped_column(String(12), default="office")  # office|remote|site|leave|absent
    note: Mapped[str] = mapped_column(Text, default="")


class AttendanceCorrection(Base, IdMixin):
    __tablename__ = "attendance_corrections"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    work_date: Mapped[date] = mapped_column(Date)
    check_in: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    check_out: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    mode: Mapped[str] = mapped_column(String(12), default="office")
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(12), default="pending")
    decided_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Holiday(Base, IdMixin):
    __tablename__ = "holidays"
    day: Mapped[date] = mapped_column(Date, unique=True)
    name: Mapped[str] = mapped_column(String(160))


class LeavePolicy(Base, IdMixin):
    """Configurable leave categories. No statutory entitlements are hard-coded."""

    __tablename__ = "leave_policies"
    category: Mapped[str] = mapped_column(String(60), unique=True)
    annual_days: Mapped[float] = mapped_column(Float, default=0)
    requires_approval: Mapped[bool] = mapped_column(Boolean, default=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str] = mapped_column(Text, default="")


class LeaveRequest(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "leave_requests"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    policy_id: Mapped[int] = mapped_column(ForeignKey("leave_policies.id"))
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    days: Mapped[float] = mapped_column(Float)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(12), default="pending")  # pending|approved|rejected|cancelled
    decided_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    decided_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    decision_note: Mapped[str] = mapped_column(Text, default="")


class Meeting(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "meetings"
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(20), default="internal")  # internal|client|site_visit|review|submission
    starts_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    ends_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    location: Mapped[str] = mapped_column(String(200), default="")
    agenda: Mapped[str] = mapped_column(Text, default="")
    minutes: Mapped[str] = mapped_column(Text, default="")
    decisions: Mapped[str] = mapped_column(Text, default="")
    action_items: Mapped[list] = mapped_column(JSON, default=list)  # [{"text","assignee_id","due","task_id"}]
    external_attendees: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


class MeetingAttendee(Base):
    __tablename__ = "meeting_attendees"
    meeting_id: Mapped[int] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)


class SiteReport(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "site_reports"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    visit_date: Mapped[date] = mapped_column(Date)
    visitor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    contractor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("consultants.id", ondelete="SET NULL"), nullable=True)
    work_progress: Mapped[str] = mapped_column(Text, default="")
    observations: Mapped[str] = mapped_column(Text, default="")
    required_decisions: Mapped[str] = mapped_column(Text, default="")
    photo_file_ids: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(12), default="open")


class SiteIssue(Base, IdMixin, TimestampMixin):
    __tablename__ = "site_issues"
    site_report_id: Mapped[Optional[int]] = mapped_column(ForeignKey("site_reports.id", ondelete="CASCADE"), nullable=True, index=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    category: Mapped[str] = mapped_column(String(40), default="other")
    description: Mapped[str] = mapped_column(Text)
    responsible_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    follow_up_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(12), default="open")  # open|in_progress|resolved
    task_id: Mapped[Optional[int]] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)


class RFI(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "rfis"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    number: Mapped[str] = mapped_column(String(30))
    subject: Mapped[str] = mapped_column(String(255))
    question: Mapped[str] = mapped_column(Text, default="")
    raised_by: Mapped[str] = mapped_column(String(160), default="")
    assigned_to: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    response: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(12), default="open")  # open|answered|closed


class Material(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "materials"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    item_code: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(255))
    specification: Mapped[str] = mapped_column(Text, default="")
    unit: Mapped[str] = mapped_column(String(20), default="nos")
    quantity: Mapped[float] = mapped_column(Float, default=0)
    estimated_rate: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    quoted_rate: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    approved_rate: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    supplier_id: Mapped[Optional[int]] = mapped_column(ForeignKey("consultants.id", ondelete="SET NULL"), nullable=True)
    approval_status: Mapped[str] = mapped_column(String(12), default="pending")  # pending|approved|rejected
    delivery_status: Mapped[str] = mapped_column(String(12), default="not_ordered")  # not_ordered|ordered|delivered|partial
    related_file_ids: Mapped[list] = mapped_column(JSON, default=list)


class SupplierQuotation(Base, IdMixin):
    __tablename__ = "supplier_quotations"
    material_id: Mapped[int] = mapped_column(ForeignKey("materials.id", ondelete="CASCADE"), index=True)
    supplier_id: Mapped[Optional[int]] = mapped_column(ForeignKey("consultants.id", ondelete="SET NULL"), nullable=True)
    supplier_name: Mapped[str] = mapped_column(String(200), default="")
    rate: Mapped[float] = mapped_column(Float)
    quoted_on: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="")
