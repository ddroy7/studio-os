"""Clients, consultants, projects, teams, phases, templates."""
from __future__ import annotations

from datetime import date, datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..db import Base
from .base import DemoMixin, IdMixin, TimestampMixin, utcnow


class Client(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "clients"
    client_code: Mapped[str] = mapped_column(String(30), unique=True)
    kind: Mapped[str] = mapped_column(String(20), default="individual")  # individual|organization
    name: Mapped[str] = mapped_column(String(200), index=True)
    contact_person: Mapped[str] = mapped_column(String(160), default="")
    email: Mapped[str] = mapped_column(String(160), default="")  # private
    phone: Mapped[str] = mapped_column(String(40), default="")  # private
    address: Mapped[str] = mapped_column(Text, default="")  # private
    requirements: Mapped[str] = mapped_column(Text, default="")
    agreements: Mapped[str] = mapped_column(Text, default="")  # contractual (restricted)
    follow_up_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="potential")  # potential|active|previous|inactive
    contacts: Mapped[list["ClientContact"]] = relationship(cascade="all, delete-orphan")


class ClientContact(Base, IdMixin):
    __tablename__ = "client_contacts"
    client_id: Mapped[int] = mapped_column(ForeignKey("clients.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    role: Mapped[str] = mapped_column(String(120), default="")
    email: Mapped[str] = mapped_column(String(160), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")


class ClientInteraction(Base, IdMixin):
    """Communication history entry for a client or consultant."""

    __tablename__ = "client_interactions"
    client_id: Mapped[Optional[int]] = mapped_column(ForeignKey("clients.id", ondelete="CASCADE"), nullable=True, index=True)
    consultant_id: Mapped[Optional[int]] = mapped_column(ForeignKey("consultants.id", ondelete="CASCADE"), nullable=True, index=True)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    channel: Mapped[str] = mapped_column(String(30), default="note")  # call|email|meeting|site|note
    summary: Mapped[str] = mapped_column(Text)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


class Consultant(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "consultants"
    name: Mapped[str] = mapped_column(String(200), index=True)
    kind: Mapped[str] = mapped_column(String(20), default="company")  # company|individual
    category: Mapped[str] = mapped_column(String(40), default="other")
    contact_person: Mapped[str] = mapped_column(String(160), default="")
    email: Mapped[str] = mapped_column(String(160), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    address: Mapped[str] = mapped_column(Text, default="")
    expertise: Mapped[str] = mapped_column(Text, default="")
    notes: Mapped[str] = mapped_column(Text, default="")


class ProjectTemplate(Base, IdMixin, TimestampMixin):
    __tablename__ = "project_templates"
    key: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    phases: Mapped[list] = mapped_column(JSON, default=list)  # [{"name":..., "deliverables":[...], "requires_approval":bool}]
    is_builtin: Mapped[bool] = mapped_column(Boolean, default=False)


class Project(Base, IdMixin, TimestampMixin, DemoMixin):
    __tablename__ = "projects"
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200), index=True)
    client_id: Mapped[Optional[int]] = mapped_column(ForeignKey("clients.id", ondelete="SET NULL"), nullable=True)
    project_type: Mapped[str] = mapped_column(String(40), default="other")
    location: Mapped[str] = mapped_column(String(200), default="")
    address: Mapped[str] = mapped_column(Text, default="")
    description: Mapped[str] = mapped_column(Text, default="")
    site_area: Mapped[str] = mapped_column(String(60), default="")
    built_up_area: Mapped[str] = mapped_column(String(60), default="")
    scope: Mapped[str] = mapped_column(Text, default="")
    design_services: Mapped[str] = mapped_column(Text, default="")
    construction_services: Mapped[str] = mapped_column(Text, default="")
    manager_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    start_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    target_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    completion_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    current_phase: Mapped[str] = mapped_column(String(120), default="")
    status: Mapped[str] = mapped_column(String(20), default="active", index=True)
    priority: Mapped[str] = mapped_column(String(10), default="normal")
    progress: Mapped[int] = mapped_column(Integer, default=0)
    cover_image: Mapped[str] = mapped_column(String(255), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    tags: Mapped[list] = mapped_column(JSON, default=list)
    source: Mapped[str] = mapped_column(Text, default="")  # e.g. a public URL for verified public records
    data_origin: Mapped[str] = mapped_column(String(30), default="business")  # business|public_verified|fictional_demo
    template_key: Mapped[str] = mapped_column(String(40), default="")
    # Restricted financial fields (finance.view)
    fee: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    contract_value: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    estimated_construction_cost: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    payment_milestones: Mapped[list] = mapped_column(JSON, default=list)
    expenses: Mapped[list] = mapped_column(JSON, default=list)
    financial_notes: Mapped[str] = mapped_column(Text, default="")

    aliases: Mapped[list["ProjectAlias"]] = relationship(cascade="all, delete-orphan")
    members: Mapped[list["ProjectMember"]] = relationship(cascade="all, delete-orphan")
    phases: Mapped[list["ProjectPhase"]] = relationship(cascade="all, delete-orphan", order_by="ProjectPhase.sort_order")
    client: Mapped[Optional[Client]] = relationship()


class ProjectAlias(Base, IdMixin):
    __tablename__ = "project_aliases"
    __table_args__ = (UniqueConstraint("project_id", "alias"),)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    alias: Mapped[str] = mapped_column(String(200))


class ProjectMember(Base, IdMixin):
    __tablename__ = "project_members"
    __table_args__ = (UniqueConstraint("project_id", "user_id"),)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    project_role: Mapped[str] = mapped_column(String(40), default="member")  # manager|architect|designer|member|site|viewer
    responsibility: Mapped[str] = mapped_column(String(200), default="")
    can_approve: Mapped[bool] = mapped_column(Boolean, default=False)
    added_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ProjectConsultant(Base, IdMixin):
    __tablename__ = "project_consultants"
    __table_args__ = (UniqueConstraint("project_id", "consultant_id"),)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    consultant_id: Mapped[int] = mapped_column(ForeignKey("consultants.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(120), default="")


class ProjectPhase(Base, IdMixin):
    __tablename__ = "project_phases"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending|active|completed|skipped
    start_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    end_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    deliverables: Mapped[list] = mapped_column(JSON, default=list)
    requires_approval: Mapped[bool] = mapped_column(Boolean, default=False)
    approved_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class ProjectMilestone(Base, IdMixin):
    __tablename__ = "project_milestones"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    phase_id: Mapped[Optional[int]] = mapped_column(ForeignKey("project_phases.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(200))
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    kind: Mapped[str] = mapped_column(String(30), default="milestone")  # milestone|submission|deadline
    done: Mapped[bool] = mapped_column(Boolean, default=False)


class ProjectNote(Base, IdMixin):
    """Project notes / discussion comments shown on the Overview & activity feed."""

    __tablename__ = "project_notes"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
