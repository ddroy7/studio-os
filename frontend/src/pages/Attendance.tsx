import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { LogIn, LogOut, Plus, Trash2 } from "lucide-react";
import { del, get, post, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useUsers } from "../components/pickers";
import {
  Badge, Button, DataTable, Empty, ErrorBox, Field, Input, Modal, Page, PageHeader, Panel, Select, Spinner, Status, Tabs,
  Textarea, cx, fmtDate, fmtTime, titleCase, todayISO,
} from "../components/ui";
import { DecideModal, WEEKDAYS, hoursBetween, monthDays, monthLabel, parseISO, shiftMonth, tzOffset, useAct } from "./admin/shared";

const MODES = ["office", "remote", "site"];
type Tab = "me" | "team" | "grid" | "corrections" | "holidays";

export default function Attendance() {
  const { has } = useAuth();
  const mgr = has("attendance.view_all");
  const [tab, setTab] = useState<Tab>("me");
  const tabs: { key: Tab; label: string }[] = [{ key: "me", label: "My attendance" }];
  if (mgr) tabs.push({ key: "team", label: "Today — team" }, { key: "grid", label: "Month grid" });
  tabs.push({ key: "corrections", label: has("leave.approve") ? "Corrections" : "My corrections" }, { key: "holidays", label: "Holidays" });
  return (
    <>
      <PageHeader title="Attendance" subtitle="Manual check-in and check-out only. No location, webcam, screen or activity tracking." />
      <div className="px-6"><Tabs tabs={tabs} value={tab} onChange={setTab} /></div>
      <Page>
        {tab === "me" && <Mine />}
        {tab === "team" && <TeamToday />}
        {tab === "grid" && <MonthGrid />}
        {tab === "corrections" && <Corrections />}
        {tab === "holidays" && <Holidays />}
      </Page>
    </>
  );
}

// ---------------------------------------------------------------- my attendance
function Mine() {
  const { me } = useAuth();
  const [mode, setMode] = useState("office");
  const [note, setNote] = useState("");
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [corr, setCorr] = useState<string | null>(null);
  const today = useQuery({ queryKey: ["attendance-today"], queryFn: () => get<any>("/attendance/today") });
  const mon = useQuery({ queryKey: ["attendance", month, me!.user.id], queryFn: () => get<any>(`/attendance${qs({ month, user_id: me!.user.id })}`) });
  const inv = ["attendance-today", "attendance", "dashboard-me"];
  const checkIn = useAct(() => post("/attendance/check-in", { mode, note }), { ok: "Checked in", invalidate: inv });
  const checkOut = useAct(() => post("/attendance/check-out"), { ok: "Checked out", invalidate: inv });
  const t = today.data;
  return (
    <div className="space-y-5">
      <Panel title={`Today · ${fmtDate(todayISO())}`}>
        {today.isLoading ? <Spinner /> : (
          <div className="flex flex-wrap gap-6 items-end">
            <div className="text-[13px] space-y-0.5">
              <div>Checked in: <b className="num">{fmtTime(t?.check_in)}</b> {t?.mode && <Badge>{t.mode}</Badge>}</div>
              <div>Checked out: <b className="num">{fmtTime(t?.check_out)}</b></div>
              {t?.check_in && t?.check_out && <div className="text-muted num">{hoursBetween(t.check_in, t.check_out)} h</div>}
            </div>
            {!t?.check_in ? (
              <>
                <Field label="Working from" className="w-36"><Select value={mode} onChange={(e) => setMode(e.target.value)} options={MODES} /></Field>
                <Field label="Note (optional)" className="w-64"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <Button variant="primary" icon={<LogIn size={14} />} disabled={checkIn.isPending} onClick={() => checkIn.mutate()}>Check in</Button>
              </>
            ) : !t?.check_out ? (
              <Button variant="primary" icon={<LogOut size={14} />} disabled={checkOut.isPending} onClick={() => checkOut.mutate()}>Check out</Button>
            ) : <span className="text-muted text-[12px]">Day complete.</span>}
            <Button variant="ghost" onClick={() => setCorr(todayISO())}>Request correction…</Button>
          </div>
        )}
      </Panel>
      <Panel title={monthLabel(month)} actions={<>
        <Button size="sm" onClick={() => setMonth(shiftMonth(month, -1))}>‹ Prev</Button>
        <Button size="sm" onClick={() => setMonth(todayISO().slice(0, 7))}>Today</Button>
        <Button size="sm" onClick={() => setMonth(shiftMonth(month, 1))}>Next ›</Button></>}>
        {mon.isLoading ? <Spinner /> : <MonthCalendar month={month} data={mon.data} onPick={(d) => setCorr(d)} />}
        <p className="text-[12px] text-muted mt-2">Click a day to request a correction for it.</p>
      </Panel>
      <CorrectionModal date={corr} onClose={() => setCorr(null)} />
    </div>
  );
}

function MonthCalendar({ month, data, onPick }: { month: string; data: any; onPick: (d: string) => void }) {
  const days = monthDays(month);
  const lead = (parseISO(days[0]).getDay() + 6) % 7;
  const recs = new Map<string, any>((data?.records ?? []).map((r: any) => [r.work_date, r]));
  const weekly: string[] = data?.weekly_holidays ?? [];
  const hol: Record<string, string> = data?.holidays ?? {};
  const today = todayISO();
  return (
    <div className="grid grid-cols-7 border-l border-t border-line text-[12px]">
      {WEEKDAYS.map((w) => <div key={w} className="text-[12.5px] font-medium text-muted border-r border-b border-line px-2 py-1.5">{w.slice(0, 3)}</div>)}
      {Array.from({ length: lead }).map((_, i) => <div key={"x" + i} className="border-r border-b border-line bg-surface" />)}
      {days.map((d) => {
        const r = recs.get(d);
        const wd = WEEKDAYS[(parseISO(d).getDay() + 6) % 7];
        const off = weekly.includes(wd) || !!hol[d];
        return (
          <button key={d} type="button" onClick={() => onPick(d)}
            className={cx("border-r border-b border-line min-h-[64px] p-1.5 text-left align-top hover:bg-surface",
              off && "bg-surface", d === today && "outline outline-1 outline-[var(--ds-text)] -outline-offset-1")}>
            <div className="flex justify-between"><span className="num font-semibold">{Number(d.slice(8))}</span>
              {r?.mode && <span className="text-muted">{r.mode}</span>}</div>
            {hol[d] && <div className="text-muted truncate" title={hol[d]}>{hol[d]}</div>}
            {!hol[d] && off && !r && <div className="text-muted">Weekly off</div>}
            {r && <div className="num">{fmtTime(r.check_in)}–{r.check_out ? fmtTime(r.check_out) : "…"}</div>}
          </button>
        );
      })}
    </div>
  );
}

function CorrectionModal({ date, onClose }: { date: string | null; onClose: () => void }) {
  const { me } = useAuth();
  const [f, setF] = useState({ check_in: "09:30", check_out: "18:30", mode: "office", reason: "" });
  const off = tzOffset(me?.settings.timezone || "Asia/Dhaka");
  const send = useAct(() => post("/attendance/corrections", {
    work_date: date, mode: f.mode, reason: f.reason,
    check_in: f.check_in ? `${date}T${f.check_in}:00${off}` : null,
    check_out: f.check_out ? `${date}T${f.check_out}:00${off}` : null,
  }), { ok: "Correction requested", invalidate: ["corrections"], onDone: () => { setF({ ...f, reason: "" }); onClose(); } });
  return (
    <Modal open={!!date} onClose={onClose} title={`Correction request · ${fmtDate(date)}`} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.reason.trim() || send.isPending} onClick={() => send.mutate()}>Submit request</Button></>}>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Check in"><Input type="time" value={f.check_in} onChange={(e) => setF({ ...f, check_in: e.target.value })} /></Field>
        <Field label="Check out"><Input type="time" value={f.check_out} onChange={(e) => setF({ ...f, check_out: e.target.value })} /></Field>
        <Field label="Mode"><Select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} options={MODES} /></Field>
      </div>
      <Field label="Reason *"><Textarea value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      <p className="text-[12.5px] text-muted">Times are in office time ({me?.settings.timezone}). A leave approver reviews the request.</p>
    </Modal>
  );
}

// ---------------------------------------------------------------- managers
function TeamToday() {
  const { has } = useAuth();
  const today = todayISO();
  const users = useUsers();
  const q = useQuery({ queryKey: ["attendance", today.slice(0, 7), "all"], queryFn: () => get<any>(`/attendance${qs({ month: today.slice(0, 7) })}`) });
  const leave = useQuery({ queryKey: ["leave", "all", "approved"], queryFn: () => get<any[]>("/leave?scope=all&status=approved"),
    enabled: has("leave.approve") });
  if (q.isLoading || users.isLoading) return <Spinner />;
  const recs = new Map<number, any>((q.data?.records ?? []).filter((r: any) => r.work_date === today).map((r: any) => [r.user_id, r]));
  const onLeave = new Set((leave.data ?? []).filter((l) => l.start_date <= today && l.end_date >= today).map((l) => l.user_id));
  const rows = (users.data ?? []).map((u) => ({ ...u, rec: recs.get(u.id), leave: onLeave.has(u.id) }));
  const present = rows.filter((r) => r.rec?.check_in).length;
  return (
    <Panel title={`${fmtDate(today)} · ${present} of ${rows.length} checked in`} pad={false}>
      <DataTable rows={rows} initialSort={{ key: "name", dir: 1 }} columns={[
        { key: "name", label: "Name" },
        { key: "designation", label: "Designation" },
        { key: "state", label: "Status", sort: (r: any) => (r.rec?.check_in ? 0 : r.leave ? 1 : 2), render: (r: any) =>
          r.rec?.check_in ? (r.rec.check_out ? <Badge>Checked out</Badge> : <Badge tone="ok">In</Badge>)
            : r.leave ? <Badge tone="info">On leave</Badge> : <Badge tone="muted">Not checked in</Badge> },
        { key: "mode", label: "Mode", render: (r: any) => r.rec?.mode ? titleCase(r.rec.mode) : "—" },
        { key: "in", label: "In", render: (r: any) => fmtTime(r.rec?.check_in) },
        { key: "out", label: "Out", render: (r: any) => fmtTime(r.rec?.check_out) },
      ]} />
    </Panel>
  );
}

function MonthGrid() {
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const users = useUsers();
  const q = useQuery({ queryKey: ["attendance", month, "all"], queryFn: () => get<any>(`/attendance${qs({ month })}`) });
  const days = monthDays(month);
  const weekly: string[] = q.data?.weekly_holidays ?? [];
  const hol: Record<string, string> = q.data?.holidays ?? {};
  const map = new Map<string, any>((q.data?.records ?? []).map((r: any) => [`${r.user_id}|${r.work_date}`, r]));
  const isOff = (d: string) => weekly.includes(WEEKDAYS[(parseISO(d).getDay() + 6) % 7]) || !!hol[d];
  const sym = (r: any) => !r?.check_in ? "" : r.mode === "remote" ? "R" : r.mode === "site" ? "S" : "●";
  return (
    <Panel title={monthLabel(month)} pad={false} actions={<>
      <Button size="sm" onClick={() => setMonth(shiftMonth(month, -1))}>‹ Prev</Button>
      <Button size="sm" onClick={() => setMonth(shiftMonth(month, 1))}>Next ›</Button></>}>
      {q.isLoading ? <div className="p-3"><Spinner /></div> : (
        <div className="overflow-x-auto">
          <table className="ds text-[12.5px]">
            <thead><tr><th className="sticky left-0 bg-bg">Name</th>
              {days.map((d) => <th key={d} className={cx("!px-1 text-center num", isOff(d) && "bg-surface")} title={hol[d]}>{Number(d.slice(8))}</th>)}
              <th className="num">Days</th></tr></thead>
            <tbody>{(users.data ?? []).map((u) => {
              const n = days.filter((d) => map.get(`${u.id}|${d}`)?.check_in).length;
              return (
                <tr key={u.id}><td className="sticky left-0 bg-bg whitespace-nowrap">{u.name}</td>
                  {days.map((d) => {
                    const r = map.get(`${u.id}|${d}`);
                    return <td key={d} className={cx("!px-1 text-center", isOff(d) && "bg-surface")}
                      title={r ? `${fmtTime(r.check_in)}–${fmtTime(r.check_out)} ${r.mode}` : ""}>{sym(r)}</td>;
                  })}
                  <td className="num">{n}</td></tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      <div className="p-2 text-[12px] text-muted">● office · R remote · S site · shaded = weekly holiday / public holiday</div>
    </Panel>
  );
}

// ---------------------------------------------------------------- corrections
function Corrections() {
  const { has, me } = useAuth();
  const [status, setStatus] = useState("pending");
  const [dec, setDec] = useState<{ id: number; approve: boolean } | null>(null);
  const q = useQuery({ queryKey: ["corrections", status], queryFn: () => get<any[]>(`/attendance/corrections${qs({ status })}`) });
  const decide = useAct((a: { id: number; approve: boolean; note: string }) =>
    post(`/attendance/corrections/${a.id}/decide`, { approve: a.approve, note: a.note }),
  { ok: "Decision recorded", invalidate: ["corrections", "attendance", "approvals"], onDone: () => setDec(null) });
  const approver = has("leave.approve");
  return (
    <Panel title="Attendance corrections" actions={
      <Select aria-label="Status filter" className="!h-7 w-32" value={status} onChange={(e) => setStatus(e.target.value)} options={["pending", "approved", "rejected"]} />}>
      <ErrorBox error={q.error} />
      {q.isLoading ? <Spinner /> : <DataTable rows={q.data ?? []} filter={false} empty="No corrections." columns={[
        ...(approver ? [{ key: "user", label: "Person", render: (r: any) => r.user?.name ?? "—" }] : []),
        { key: "work_date", label: "Date", render: (r: any) => fmtDate(r.work_date) },
        { key: "times", label: "Requested", render: (r: any) => `${fmtTime(r.check_in)}–${fmtTime(r.check_out)} · ${r.mode}` },
        { key: "reason", label: "Reason" },
        { key: "status", label: "Status", render: (r: any) => <Status value={r.status} /> },
        ...(approver && status === "pending" ? [{ key: "act", label: "", render: (r: any) => r.user_id === me?.user.id
          ? <span className="text-muted text-[12px]">Your request</span>
          : <span className="flex gap-1">
            <Button size="sm" onClick={() => setDec({ id: r.id, approve: true })}>Approve</Button>
            <Button size="sm" variant="danger" onClick={() => setDec({ id: r.id, approve: false })}>Reject</Button></span> }] : []),
      ]} />}
      {dec && <DecideModal open onClose={() => setDec(null)} approve={dec.approve} busy={decide.isPending}
        title={dec.approve ? "Approve correction" : "Reject correction"} onSubmit={(note) => decide.mutate({ ...dec, note })} />}
    </Panel>
  );
}

// ---------------------------------------------------------------- holidays
function Holidays() {
  const { has, me } = useAuth();
  const [year, setYear] = useState(Number(todayISO().slice(0, 4)));
  const [f, setF] = useState({ day: "", name: "" });
  const q = useQuery({ queryKey: ["holidays", year], queryFn: () => get<any[]>(`/holidays${qs({ year })}`) });
  const add = useAct(() => post("/holidays", f), { ok: "Holiday added", invalidate: ["holidays", "attendance"], onDone: () => setF({ day: "", name: "" }) });
  const remove = useAct((id: number) => del(`/holidays/${id}`), { ok: "Holiday removed", invalidate: ["holidays", "attendance"] });
  const can = has("settings.manage");
  return (
    <div className="space-y-5">
      <Panel title={`Public holidays ${year}`} actions={<>
        <Button size="sm" onClick={() => setYear(year - 1)}>‹ {year - 1}</Button>
        <Button size="sm" onClick={() => setYear(year + 1)}>{year + 1} ›</Button></>}>
        <p className="text-[12px] text-muted mb-2">Weekly holidays: {(me?.settings.weekly_holidays ?? []).join(", ") || "none"} (set in Settings → Office).</p>
        {q.isLoading ? <Spinner /> : (q.data ?? []).length === 0 ? <Empty>No holidays recorded for {year}.</Empty> : (
          <table className="ds"><thead><tr><th>Date</th><th>Day</th><th>Name</th>{can && <th />}</tr></thead>
            <tbody>{(q.data ?? []).map((h) => (
              <tr key={h.id}><td className="num">{fmtDate(h.day)}</td><td>{WEEKDAYS[(parseISO(h.day).getDay() + 6) % 7]}</td><td>{h.name}</td>
                {can && <td className="text-right"><Button size="sm" variant="ghost" aria-label={`Delete ${h.name}`} icon={<Trash2 size={13} />}
                  onClick={() => confirm(`Delete holiday "${h.name}"?`) && remove.mutate(h.id)} /></td>}</tr>))}</tbody></table>
        )}
      </Panel>
      {can && (
        <Panel title="Add holiday">
          <div className="flex flex-wrap gap-3 items-end">
            <Field label="Date"><Input type="date" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></Field>
            <Field label="Name" className="w-72"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Button variant="primary" icon={<Plus size={13} />} disabled={!f.day || !f.name.trim() || add.isPending} onClick={() => add.mutate()}>Add</Button>
          </div>
        </Panel>
      )}
    </div>
  );
}
