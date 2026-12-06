"""Attendance (manual check-in/out, corrections), leave (policies, requests, balances), holidays, timesheets.

No webcam, screenshot, keystroke or background activity monitoring exists anywhere in this application.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import APIRouter
from sqlalchemy import func, select

from ..models import (Attendance, AttendanceCorrection, Holiday, LeavePolicy, LeaveRequest, Project, ProjectMember, Task,
                      TimeEntry, User, utcnow)
from ..services.access import can_manage_project, ensure_project_view, ensure_task_view
from ..services.common import get_setting, office_today, to_utc_naive
from .deps import (Depends, HTTPException, In, Principal, Session, apply, audit, current_principal, get_db, get_or_404,
                   notify, require, require_any, row_dict, user_brief, user_label)

router = APIRouter(prefix="/api", tags=["hr"])

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _approvers(db: Session, perm: str, exclude: int) -> list[int]:
    from ..security.auth import load_permissions

    return [u.id for u in db.execute(select(User).where(User.is_active.is_(True))).scalars()
            if perm in load_permissions(db, u) and u.id != exclude]


# ================================================================ attendance
class CheckIn(In):
    mode: str = "office"  # office|remote|site
    note: str = ""


@router.get("/attendance/today")
def attendance_today(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    a = db.execute(select(Attendance).where(Attendance.user_id == p.id, Attendance.work_date == office_today(db))).scalar_one_or_none()
    return row_dict(a) if a else None


@router.post("/attendance/check-in")
def check_in(body: CheckIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    if body.mode not in {"office", "remote", "site"}:
        raise HTTPException(422, "Invalid mode")
    today = office_today(db)
    a = db.execute(select(Attendance).where(Attendance.user_id == p.id, Attendance.work_date == today)).scalar_one_or_none()
    if a and a.check_in:
        raise HTTPException(409, "Already checked in today")
    if a is None:
        a = Attendance(user_id=p.id, work_date=today)
        db.add(a)
    a.check_in, a.mode, a.note = utcnow(), body.mode, body.note
    db.commit()
    return row_dict(a)


@router.post("/attendance/check-out")
def check_out(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    a = db.execute(select(Attendance).where(Attendance.user_id == p.id, Attendance.work_date == office_today(db))).scalar_one_or_none()
    if not a or not a.check_in:
        raise HTTPException(409, "Check in first")
    a.check_out = utcnow()
    db.commit()
    return row_dict(a)


@router.get("/attendance")
def attendance(month: str = "", user_id: int | None = None, p: Principal = Depends(current_principal),
               db: Session = Depends(get_db)):
    """Monthly attendance. Others' records require attendance.view_all."""
    today = office_today(db)
    y, m = (int(x) for x in month.split("-")) if month else (today.year, today.month)
    start = date(y, m, 1)
    end = (date(y + (m == 12), (m % 12) + 1, 1) - timedelta(days=1))
    q = select(Attendance).where(Attendance.work_date.between(start, end))
    if user_id and user_id != p.id:
        if not p.has("attendance.view_all"):
            raise HTTPException(403, "Not permitted")
        q = q.where(Attendance.user_id == user_id)
    elif not user_id and p.has("attendance.view_all"):
        pass
    else:
        q = q.where(Attendance.user_id == p.id)
    rows = db.execute(q.order_by(Attendance.work_date)).scalars()
    hol = {h.day.isoformat(): h.name for h in db.execute(select(Holiday).where(Holiday.day.between(start, end))).scalars()}
    weekly = get_setting(db, "weekly_holidays") or []
    out = []
    for a in rows:
        d = row_dict(a)
        d["user"] = user_brief(db, a.user_id)
        if a.check_in and a.check_out:
            d["hours"] = round((a.check_out - a.check_in).total_seconds() / 3600, 2)
        out.append(d)
    return {"month": f"{y:04d}-{m:02d}", "start": start.isoformat(), "end": end.isoformat(), "records": out,
            "holidays": hol, "weekly_holidays": weekly}


class CorrectionIn(In):
    work_date: date
    check_in: datetime | None = None
    check_out: datetime | None = None
    mode: str = "office"
    reason: str


@router.post("/attendance/corrections")
def request_correction(body: CorrectionIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    c = AttendanceCorrection(user_id=p.id, work_date=body.work_date, mode=body.mode, reason=body.reason,
                             check_in=to_utc_naive(body.check_in) if body.check_in else None,
                             check_out=to_utc_naive(body.check_out) if body.check_out else None)
    db.add(c)
    notify(db, _approvers(db, "leave.approve", p.id), "attendance_correction",
           f"Attendance correction from {user_label(db, p.id)}", body.reason[:140], "/approvals")
    db.commit()
    return row_dict(c)


@router.get("/attendance/corrections")
def corrections(status: str = "pending", p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(AttendanceCorrection).where(AttendanceCorrection.status == status)
    if not p.has("leave.approve"):
        q = q.where(AttendanceCorrection.user_id == p.id)
    return [{**row_dict(c), "user": user_brief(db, c.user_id)} for c in db.execute(q).scalars()]


class DecisionIn(In):
    approve: bool
    note: str = ""


@router.post("/attendance/corrections/{cid}/decide")
def decide_correction(cid: int, body: DecisionIn, p: Principal = Depends(require("leave.approve")), db: Session = Depends(get_db)):
    c = get_or_404(db, AttendanceCorrection, cid, "Correction")
    if c.user_id == p.id:
        raise HTTPException(403, "You cannot approve your own correction")
    if c.status != "pending":
        raise HTTPException(409, "Already decided")
    c.status, c.decided_by = ("approved" if body.approve else "rejected"), p.id
    if body.approve:
        a = db.execute(select(Attendance).where(Attendance.user_id == c.user_id, Attendance.work_date == c.work_date)).scalar_one_or_none()
        if a is None:
            a = Attendance(user_id=c.user_id, work_date=c.work_date)
            db.add(a)
        a.check_in, a.check_out, a.mode = c.check_in or a.check_in, c.check_out or a.check_out, c.mode
        a.note = f"Corrected: {c.reason}"
    audit(db, p.id, "attendance.correction_" + c.status, "attendance_correction", cid, user_label(db, c.user_id))
    notify(db, [c.user_id], "attendance_correction", f"Attendance correction {c.status}", body.note, "/attendance")
    db.commit()
    return {"ok": True}


# ================================================================ holidays
class HolidayIn(In):
    day: date
    name: str


@router.get("/holidays")
def holidays(year: int | None = None, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(Holiday).order_by(Holiday.day)
    if year:
        q = q.where(Holiday.day.between(date(year, 1, 1), date(year, 12, 31)))
    return [row_dict(h) for h in db.execute(q).scalars()]


@router.post("/holidays")
def add_holiday(body: HolidayIn, p: Principal = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    if db.execute(select(Holiday.id).where(Holiday.day == body.day)).first():
        raise HTTPException(409, "A holiday already exists on this date")
    h = Holiday(day=body.day, name=body.name)
    db.add(h)
    db.commit()
    return row_dict(h)


@router.delete("/holidays/{hid}")
def del_holiday(hid: int, p: Principal = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    db.delete(get_or_404(db, Holiday, hid, "Holiday"))
    db.commit()
    return {"ok": True}


# ================================================================ leave
@router.get("/leave/policies")
def policies(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    return [row_dict(x) for x in db.execute(select(LeavePolicy).order_by(LeavePolicy.id)).scalars()]


class PolicyIn(In):
    category: str
    annual_days: float = 0
    requires_approval: bool = True
    active: bool = True
    notes: str = ""


@router.post("/leave/policies")
def save_policy(body: PolicyIn, p: Principal = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    pol = db.execute(select(LeavePolicy).where(LeavePolicy.category == body.category)).scalar_one_or_none()
    if pol is None:
        pol = LeavePolicy(category=body.category)
        db.add(pol)
    apply(pol, body.model_dump())
    audit(db, p.id, "leave.policy", "leave_policy", None, f"{body.category}: {body.annual_days} days/year")
    db.commit()
    return row_dict(pol)


def working_days(db: Session, start: date, end: date) -> float:
    weekly = set(get_setting(db, "weekly_holidays") or [])
    hol = set(db.execute(select(Holiday.day).where(Holiday.day.between(start, end))).scalars())
    n, d = 0, start
    while d <= end:
        if WEEKDAYS[d.weekday()] not in weekly and d not in hol:
            n += 1
        d += timedelta(days=1)
    return float(n)


def balances(db: Session, user_id: int, year: int) -> list[dict]:
    out = []
    for pol in db.execute(select(LeavePolicy).where(LeavePolicy.active.is_(True))).scalars():
        used = db.execute(select(func.coalesce(func.sum(LeaveRequest.days), 0)).where(
            LeaveRequest.user_id == user_id, LeaveRequest.policy_id == pol.id, LeaveRequest.status == "approved",
            LeaveRequest.start_date.between(date(year, 1, 1), date(year, 12, 31)))).scalar()
        pending = db.execute(select(func.coalesce(func.sum(LeaveRequest.days), 0)).where(
            LeaveRequest.user_id == user_id, LeaveRequest.policy_id == pol.id, LeaveRequest.status == "pending")).scalar()
        out.append({"policy_id": pol.id, "category": pol.category, "entitlement": pol.annual_days, "used": used,
                    "pending": pending, "remaining": pol.annual_days - used if pol.annual_days else None})
    return out


@router.get("/leave/balance")
def my_balance(user_id: int | None = None, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    uid = user_id or p.id
    if uid != p.id and not p.has("leave.approve"):
        raise HTTPException(403, "Not permitted")
    return balances(db, uid, office_today(db).year)


class LeaveIn(In):
    policy_id: int
    start_date: date
    end_date: date
    reason: str = ""


@router.post("/leave")
def request_leave(body: LeaveIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    pol = get_or_404(db, LeavePolicy, body.policy_id, "Leave category")
    if body.end_date < body.start_date:
        raise HTTPException(422, "End date is before start date")
    overlap = db.execute(select(LeaveRequest.id).where(LeaveRequest.user_id == p.id, LeaveRequest.status.in_(["pending", "approved"]),
                                                       LeaveRequest.start_date <= body.end_date,
                                                       LeaveRequest.end_date >= body.start_date)).first()
    if overlap:
        raise HTTPException(409, "Overlaps an existing leave request")
    days = working_days(db, body.start_date, body.end_date)
    if days == 0:
        raise HTTPException(422, "The selected dates contain no working days")
    lr = LeaveRequest(user_id=p.id, policy_id=pol.id, start_date=body.start_date, end_date=body.end_date, days=days,
                      reason=body.reason, status="pending" if pol.requires_approval else "approved")
    db.add(lr)
    db.flush()
    if pol.requires_approval:
        notify(db, _approvers(db, "leave.approve", p.id), "leave_request", f"Leave request: {user_label(db, p.id)}",
               f"{pol.category}, {body.start_date:%d %b}–{body.end_date:%d %b} ({days:g} day(s))", "/approvals")
    audit(db, p.id, "leave.request", "leave_request", lr.id, f"{pol.category} {body.start_date}→{body.end_date}")
    db.commit()
    return row_dict(lr)


@router.get("/leave")
def list_leave(scope: str = "mine", status: str = "", p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(LeaveRequest).order_by(LeaveRequest.start_date.desc())
    if scope == "all":
        if not p.has("leave.approve"):
            raise HTTPException(403, "Not permitted")
    else:
        q = q.where(LeaveRequest.user_id == p.id)
    if status:
        q = q.where(LeaveRequest.status.in_(status.split(",")))
    out = []
    for lr in db.execute(q.limit(500)).scalars():
        pol = db.get(LeavePolicy, lr.policy_id)
        out.append({**row_dict(lr), "category": pol.category if pol else "", "user": user_brief(db, lr.user_id),
                    "decided_by_name": user_label(db, lr.decided_by)})
    return out


@router.post("/leave/{lid}/decide")
def decide_leave(lid: int, body: DecisionIn, p: Principal = Depends(require("leave.approve")), db: Session = Depends(get_db)):
    lr = get_or_404(db, LeaveRequest, lid, "Leave request")
    if lr.user_id == p.id:
        raise HTTPException(403, "You cannot approve your own leave")
    if lr.status != "pending":
        raise HTTPException(409, "Already decided")
    lr.status = "approved" if body.approve else "rejected"
    lr.decided_by, lr.decided_at, lr.decision_note = p.id, utcnow(), body.note
    notify(db, [lr.user_id], "leave_decision", f"Leave {lr.status}", f"{lr.start_date:%d %b}–{lr.end_date:%d %b}. {body.note}",
           "/leave", critical=True)
    audit(db, p.id, "leave." + lr.status, "leave_request", lid, f"{user_label(db, lr.user_id)} {lr.start_date}→{lr.end_date}")
    db.commit()
    return {"ok": True}


@router.post("/leave/{lid}/cancel")
def cancel_leave(lid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    lr = get_or_404(db, LeaveRequest, lid, "Leave request")
    if lr.user_id != p.id or lr.status not in {"pending", "approved"}:
        raise HTTPException(409, "Cannot cancel")
    lr.status = "cancelled"
    db.commit()
    return {"ok": True}


# ================================================================ timesheets
class TimeIn(In):
    project_id: int | None = None
    task_id: int | None = None
    work_date: date | None = None
    hours: float | None = None
    billable: bool | None = None
    notes: str | None = None


def _validate_time(db: Session, p: Principal, body: TimeIn) -> None:
    if body.hours is not None and not (0 < body.hours <= 24):
        raise HTTPException(422, "Hours must be between 0 and 24")
    if body.project_id:
        ensure_project_view(db, p, body.project_id)
    if body.task_id:
        t = ensure_task_view(db, p, body.task_id)
        if body.project_id and t.project_id != body.project_id:
            raise HTTPException(422, "Task does not belong to the project")


@router.get("/timesheets")
def list_time(week_start: date | None = None, user_id: int | None = None, status: str = "", project_id: int | None = None,
              p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    q = select(TimeEntry).order_by(TimeEntry.work_date)
    uid = user_id or p.id
    if uid != p.id:
        managed = project_id and can_manage_project(db, p, project_id)
        if not (p.has("timesheets.approve") or managed):
            raise HTTPException(403, "Not permitted")
    if user_id or not (status and p.has("timesheets.approve")):
        q = q.where(TimeEntry.user_id == uid)
    if week_start:
        q = q.where(TimeEntry.work_date.between(week_start, week_start + timedelta(days=6)))
    if status:
        q = q.where(TimeEntry.status.in_(status.split(",")))
    if project_id:
        q = q.where(TimeEntry.project_id == project_id)
    out = []
    for e in db.execute(q.limit(2000)).scalars():
        pr = db.get(Project, e.project_id) if e.project_id else None
        t = db.get(Task, e.task_id) if e.task_id else None
        out.append({**row_dict(e), "project": pr and {"id": pr.id, "code": pr.code, "name": pr.name},
                    "task": t and {"id": t.id, "title": t.title}, "user": user_brief(db, e.user_id)})
    return out


@router.post("/timesheets")
def add_time(body: TimeIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    if not body.work_date or body.hours is None:
        raise HTTPException(422, "Date and hours are required")
    _validate_time(db, p, body)
    if body.task_id and not body.project_id:
        body.project_id = db.get(Task, body.task_id).project_id
    e = TimeEntry(user_id=p.id, project_id=body.project_id, task_id=body.task_id, work_date=body.work_date,
                  hours=body.hours, billable=body.billable if body.billable is not None else True, notes=body.notes or "")
    db.add(e)
    db.commit()
    return row_dict(e)


@router.patch("/timesheets/{eid}")
def edit_time(eid: int, body: TimeIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    e = get_or_404(db, TimeEntry, eid, "Entry")
    if e.user_id != p.id or e.status not in {"draft", "rejected"}:
        raise HTTPException(409, "Only your draft or rejected entries can be edited")
    _validate_time(db, p, body)
    apply(e, body.model_dump(exclude_unset=True))
    e.status = "draft"
    db.commit()
    return row_dict(e)


@router.delete("/timesheets/{eid}")
def delete_time(eid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    e = get_or_404(db, TimeEntry, eid, "Entry")
    if e.user_id != p.id or e.status not in {"draft", "rejected"}:
        raise HTTPException(409, "Only your draft entries can be deleted")
    db.delete(e)
    db.commit()
    return {"ok": True}


class SubmitWeekIn(In):
    week_start: date


@router.post("/timesheets/submit")
def submit_week(body: SubmitWeekIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    rows = list(db.execute(select(TimeEntry).where(TimeEntry.user_id == p.id, TimeEntry.status.in_(["draft", "rejected"]),
                                                   TimeEntry.work_date.between(body.week_start, body.week_start + timedelta(days=6)))).scalars())
    if not rows:
        raise HTTPException(422, "No draft entries for this week")
    for e in rows:
        e.status = "submitted"
    approvers = set(_approvers(db, "timesheets.approve", p.id))
    for e in rows:
        if e.project_id:
            pr = db.get(Project, e.project_id)
            if pr and pr.manager_id and pr.manager_id != p.id:
                approvers.add(pr.manager_id)
    notify(db, approvers, "timesheet_submitted", f"Timesheet submitted: {user_label(db, p.id)}",
           f"Week of {body.week_start:%d %b}, {sum(e.hours for e in rows):g} h", "/approvals")
    audit(db, p.id, "timesheet.submit", "timesheet", None, f"Week {body.week_start}: {len(rows)} entries")
    db.commit()
    return {"submitted": len(rows)}


class TimeDecisionIn(In):
    entry_ids: list[int]
    approve: bool
    note: str = ""


@router.post("/timesheets/decide")
def decide_time(body: TimeDecisionIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    n = 0
    owners: set[int] = set()
    for eid in body.entry_ids:
        e = get_or_404(db, TimeEntry, eid, "Entry")
        if e.user_id == p.id:
            raise HTTPException(403, "You cannot approve your own timesheet")
        if not (p.has("timesheets.approve") or (e.project_id and can_manage_project(db, p, e.project_id))):
            raise HTTPException(403, "Not permitted")
        if e.status != "submitted":
            continue
        e.status = "approved" if body.approve else "rejected"
        e.approved_by, e.approved_at = p.id, utcnow()
        n += 1
        owners.add(e.user_id)
    if n:
        notify(db, sorted(owners), "timesheet_decision", f"Timesheet {'approved' if body.approve else 'returned'}", body.note, "/timesheets")
        audit(db, p.id, "timesheet." + ("approve" if body.approve else "reject"), "timesheet", None, f"{n} entries")
    db.commit()
    return {"updated": n}


@router.post("/timesheets/timer/start")
def timer_start(body: TimeIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Optional timer. Started and stopped only by the employee; nothing runs in the background."""
    _validate_time(db, p, body)
    running = db.execute(select(TimeEntry).where(TimeEntry.user_id == p.id, TimeEntry.timer_started_at.is_not(None))).scalar_one_or_none()
    if running:
        raise HTTPException(409, "A timer is already running")
    if body.task_id and not body.project_id:
        body.project_id = db.get(Task, body.task_id).project_id
    e = TimeEntry(user_id=p.id, project_id=body.project_id, task_id=body.task_id, work_date=office_today(db), hours=0,
                  notes=body.notes or "", timer_started_at=utcnow())
    db.add(e)
    db.commit()
    return row_dict(e)


@router.post("/timesheets/timer/stop")
def timer_stop(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    e = db.execute(select(TimeEntry).where(TimeEntry.user_id == p.id, TimeEntry.timer_started_at.is_not(None))).scalar_one_or_none()
    if not e:
        raise HTTPException(409, "No timer running")
    e.hours = round(max(0.05, (utcnow() - e.timer_started_at).total_seconds() / 3600), 2)
    e.timer_started_at = None
    db.commit()
    return row_dict(e)
