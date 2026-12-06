"""Internal file transfers, external transmittals, messenger."""
from __future__ import annotations

from datetime import date, datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..db import Base
from .base import DemoMixin, IdMixin, TimestampMixin, utcnow


class FileTransfer(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "file_transfers"
    sender_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    task_id: Mapped[Optional[int]] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)
    subject: Mapped[str] = mapped_column(String(255))
    message: Mapped[str] = mapped_column(Text, default="")
    purpose: Mapped[str] = mapped_column(String(30), default="for_information")
    priority: Mapped[str] = mapped_column(String(10), default="normal")
    ack_required: Mapped[bool] = mapped_column(Boolean, default=True)
    expires_on: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(12), default="draft")  # draft|sent
    sent_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    sender_archived: Mapped[bool] = mapped_column(Boolean, default=False)


class TransferRecipient(Base, IdMixin):
    __tablename__ = "transfer_recipients"
    __table_args__ = (UniqueConstraint("transfer_id", "user_id"),)
    transfer_id: Mapped[int] = mapped_column(ForeignKey("file_transfers.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(4), default="to")  # to|cc
    read_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)


class TransferAttachment(Base, IdMixin):
    """Reference to an exact file state. snapshot_version_id is set for formal issues."""

    __tablename__ = "transfer_attachments"
    transfer_id: Mapped[int] = mapped_column(ForeignKey("file_transfers.id", ondelete="CASCADE"), index=True)
    file_id: Mapped[int] = mapped_column(ForeignKey("file_records.id", ondelete="CASCADE"))
    file_version_id: Mapped[Optional[int]] = mapped_column(ForeignKey("file_versions.id", ondelete="SET NULL"), nullable=True)
    name: Mapped[str] = mapped_column(String(500), default="")
    size: Mapped[int] = mapped_column(Integer, default=0)
    modified_fs: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    revision: Mapped[str] = mapped_column(String(20), default="")
    sha256: Mapped[str] = mapped_column(String(64), default="")


class Transmittal(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "transmittals"
    number: Mapped[str] = mapped_column(String(40), unique=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    sender_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    organization: Mapped[str] = mapped_column(String(200), default="")
    recipient_name: Mapped[str] = mapped_column(String(200), default="")
    recipient_contact: Mapped[str] = mapped_column(String(200), default="")
    consultant_id: Mapped[Optional[int]] = mapped_column(ForeignKey("consultants.id", ondelete="SET NULL"), nullable=True)
    client_id: Mapped[Optional[int]] = mapped_column(ForeignKey("clients.id", ondelete="SET NULL"), nullable=True)
    subject: Mapped[str] = mapped_column(String(255))
    purpose: Mapped[str] = mapped_column(String(30), default="for_information")
    issue_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    remarks: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="draft")  # draft|pending_approval|approved|issued|cancelled
    approved_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    delivery_method: Mapped[str] = mapped_column(String(30), default="")  # hand|courier|email_manual|usb|other
    delivered_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    delivery_confirmation: Mapped[str] = mapped_column(Text, default="")


class TransmittalDocument(Base, IdMixin):
    __tablename__ = "transmittal_documents"
    transmittal_id: Mapped[int] = mapped_column(ForeignKey("transmittals.id", ondelete="CASCADE"), index=True)
    file_id: Mapped[Optional[int]] = mapped_column(ForeignKey("file_records.id", ondelete="SET NULL"), nullable=True)
    drawing_id: Mapped[Optional[int]] = mapped_column(ForeignKey("drawing_register.id", ondelete="SET NULL"), nullable=True)
    snapshot_version_id: Mapped[Optional[int]] = mapped_column(ForeignKey("file_versions.id", ondelete="SET NULL"), nullable=True)
    drawing_number: Mapped[str] = mapped_column(String(60), default="")
    title: Mapped[str] = mapped_column(String(255), default="")
    revision: Mapped[str] = mapped_column(String(20), default="")
    file_format: Mapped[str] = mapped_column(String(20), default="")
    copies: Mapped[int] = mapped_column(Integer, default=1)
    remarks: Mapped[str] = mapped_column(Text, default="")


class ChatChannel(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "chat_channels"
    kind: Mapped[str] = mapped_column(String(20))  # direct|project|department|group|announcement|task
    name: Mapped[str] = mapped_column(String(160), default="")
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True)
    department_id: Mapped[Optional[int]] = mapped_column(ForeignKey("departments.id", ondelete="CASCADE"), nullable=True)
    task_id: Mapped[Optional[int]] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), nullable=True)
    direct_key: Mapped[Optional[str]] = mapped_column(String(40), unique=True, nullable=True)  # "minId:maxId"
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)


class ChatMember(Base, IdMixin):
    __tablename__ = "chat_members"
    __table_args__ = (UniqueConstraint("channel_id", "user_id"),)
    channel_id: Mapped[int] = mapped_column(ForeignKey("chat_channels.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(12), default="member")  # owner|member
    last_read_message_id: Mapped[int] = mapped_column(Integer, default=0)
    joined_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    muted: Mapped[bool] = mapped_column(Boolean, default=False)


class ChatMessage(Base, IdMixin):
    __tablename__ = "chat_messages"
    channel_id: Mapped[int] = mapped_column(ForeignKey("chat_channels.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    body: Mapped[str] = mapped_column(Text)
    reply_to_id: Mapped[Optional[int]] = mapped_column(ForeignKey("chat_messages.id", ondelete="SET NULL"), nullable=True)
    mentions: Mapped[list] = mapped_column(JSON, default=list)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    edited_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)


class MessageAttachment(Base, IdMixin):
    __tablename__ = "message_attachments"
    message_id: Mapped[int] = mapped_column(ForeignKey("chat_messages.id", ondelete="CASCADE"), index=True)
    file_id: Mapped[int] = mapped_column(ForeignKey("file_records.id", ondelete="CASCADE"))
