import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Play, Plus, Send, Square, Trash2 } from "lucide-react";
import { del, get, patch, post, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { ProjectSelect } from "../components/pickers";
import {
  Button, Checkbox, DataTable, Empty, ErrorBox, Field, Input, Modal, Page, PageHeader, Panel, Select, Spinner, Status, Tabs,
  Textarea, fmtDate, todayISO,
} from "../components/ui";
import { DecideModal, addDays, shortDay, useAct, useNewParam, weekStart } from "./admin/shared";

type Tab = "week" | "approvals";
const INV = ["timesheets", "approvals", "dashboard-me"];

export default function Timesheets() {
  const { has } = useAuth();
  const [tab, setTab] = useState<Tab>("week");
  const [open, setOpen] = useNewParam();
  const approver = has("timesheets.approve");
  return (
    <>
      <PageHeader title="Timesheets" subtitle="Hours recorded by you against projects and tasks. The timer runs only when you start it."
        actions={<Button variant="primary" icon={<Plus size={14} />} onClick={() => setOpen(true)}>Log time</Button>} />
      {approver && <div className="px-6"><Tabs tabs={[{ key: "week", label: "My week" }, { key: "approvals", label: "Approvals" }]} value={tab} onChange={setTab} /></div>}
      <Page>
        {tab === "week" ? <MyWeek /> : <Approvals />}
      </Page>
      <EntryModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}

// ---------------------------------------------------------------- my week
function MyWeek() {
  const [ws, setWs] = useState(weekStart(todayISO()));
  const [editing, setEditing] = useState<any>(null);
  const q = useQuery({ queryKey: ["timesheets", "mine", ws], queryFn: () => get<any[]>(`/timesheets${qs({ week_start: ws })}`) });
  const rows = q.data ?? [];
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const submit = useAct(() => post("/timesheets/submit", { week_start: ws }), { ok: (r: any) => `${r.submitted} entries submitted`, invalidate: INV });
  const remove = useAct((id: number) => del(`/timesheets/${id}`), { ok: "Entry deleted", invalidate: INV });
  const grid = useMemo(() => {
    const m = new Map<string, { label: ReactLabel; byDay: Record<string, number> }>();
    rows.forEach((e) => {
      const k = `${e.project?.id ?? 0}|${e.task?.id ?? 0}`;
      if (!m.has(k)) m.set(k, { label: { project: e.project, task: e.task }, byDay: {} });
      const g = m.get(k)!;
      g.byDay[e.work_date] = (g.byDay[e.work_date] ?? 0) + (e.hours || 0);
    });
    return [...m.values()];
  }, [rows]);
  const dayTotal = (d: string) => rows.filter((e) => e.work_date === d).reduce((s, e) => s + (e.hours || 0), 0);
  const total = rows.reduce((s, e) => s + (e.hours || 0), 0);
  const drafts = rows.filter((e) => ["draft", "rejected"].includes(e.status) && !e.timer_started_at).length;

  return (
    <div className="space-y-5">
      <Timer />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => setWs(addDays(ws, -7))}>‹ Prev week</Button>
        <Button size="sm" onClick={() => setWs(weekStart(todayISO()))}>This week</Button>
        <Button size="sm" onClick={() => setWs(addDays(ws, 7))}>Next week ›</Button>
        <span className="text-[13px] font-semibold ml-2">Week of {fmtDate(ws)}</span>
        <span className="text-muted num text-[12px]">{total.toFixed(2)} h</span>
        <div className="flex-1" />
        <Button variant="primary" icon={<Send size={13} />} disabled={!drafts || submit.isPending}
          onClick={() => confirm(`Submit ${drafts} draft entr${drafts === 1 ? "y" : "ies"} for approval?`) && submit.mutate()}>Submit week</Button>
      </div>
      <ErrorBox error={q.error} />
      {q.isLoading ? <Spinner /> : (
        <>
          <Panel title="Week summary" pad={false}>
            {grid.length === 0 ? <div className="p-3"><Empty>No time logged this week.</Empty></div> : (
              <div className="overflow-x-auto">
                <table className="ds">
                  <thead><tr><th>Project / task</th>{days.map((d) => <th key={d} className="text-right">{shortDay(d)}</th>)}<th className="text-right">Total</th></tr></thead>
                  <tbody>
                    {grid.map((g, i) => (
                      <tr key={i}>
                        <td><span className="num">{g.label.project?.code ?? "No project"}</span>{g.label.task && <span className="text-muted"> · {g.label.task.title}</span>}</td>
                        {days.map((d) => <td key={d} className="text-right num">{g.byDay[d] ? g.byDay[d].toFixed(2) : ""}</td>)}
                        <td className="text-right num font-semibold">{Object.values(g.byDay).reduce((a, b) => a + b, 0).toFixed(2)}</td>
                      </tr>
                    ))}
                    <tr className="font-semibold"><td>Total</td>{days.map((d) => <td key={d} className="text-right num">{dayTotal(d) ? dayTotal(d).toFixed(2) : ""}</td>)}
                      <td className="text-right num">{total.toFixed(2)}</td></tr>
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <Panel title="Entries" pad={false}>
            <DataTable rows={rows} filter={false} empty="No entries." columns={[
              { key: "work_date", label: "Date", render: (e: any) => shortDay(e.work_date) },
              { key: "project", label: "Project", render: (e: any) => e.project ? <Link className="hover:underline num" to={`/projects/${e.project.id}`}>{e.project.code}</Link> : "—" },
              { key: "task", label: "Task", render: (e: any) => e.task ? <Link className="hover:underline" to={`/tasks/${e.task.id}`}>{e.task.title}</Link> : "—" },
              { key: "hours", label: "Hours", className: "num text-right", render: (e: any) => e.timer_started_at ? <span className="text-warn">running</span> : e.hours?.toFixed(2) },
              { key: "notes", label: "Description" },
              { key: "billable", label: "Billable", render: (e: any) => (e.billable ? "Yes" : "No") },
              { key: "status", label: "Status", render: (e: any) => <Status value={e.status} /> },
              { key: "act", label: "", render: (e: any) => ["draft", "rejected"].includes(e.status) && !e.timer_started_at && (
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" aria-label="Edit entry" icon={<Pencil size={13} />} onClick={() => setEditing(e)} />
                  <Button size="sm" variant="ghost" aria-label="Delete entry" icon={<Trash2 size={13} />}
                    onClick={() => confirm("Delete this entry?") && remove.mutate(e.id)} />
                </span>) },
            ]} />
          </Panel>
        </>
      )}
      <EntryModal open={!!editing} entry={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
type ReactLabel = { project: any; task: any };

function useProjectTasks(projectId: number | null) {
  return useQuery({
    queryKey: ["tasks", "project", projectId],
    queryFn: () => get<any[]>(`/tasks${qs({ project_id: projectId, include_closed: "false" })}`),
    enabled: !!projectId,
  });
}

function EntryModal({ open, onClose, entry }: { open: boolean; onClose: () => void; entry?: any }) {
  const [projectId, setProjectId] = useState<number | null>(null);
  const [taskId, setTaskId] = useState("");
  const [date, setDate] = useState(todayISO());
  const [hours, setHours] = useState("");
  const [billable, setBillable] = useState(true);
  const [notes, setNotes] = useState("");
  useEffect(() => {
    if (!open) return;
    setProjectId(entry?.project_id ?? null);
    setTaskId(entry?.task_id ? String(entry.task_id) : "");
    setDate(entry?.work_date ?? todayISO());
    setHours(entry ? String(entry.hours) : "");
    setBillable(entry?.billable ?? true);
    setNotes(entry?.notes ?? "");
  }, [open, entry]);
  const tasks = useProjectTasks(projectId);
  const save = useAct(() => {
    const body = { project_id: projectId, task_id: taskId ? Number(taskId) : null, work_date: date, hours: Number(hours), billable, notes };
    return entry ? patch(`/timesheets/${entry.id}`, body) : post("/timesheets", body);
  }, { ok: entry ? "Entry updated" : "Time logged", invalidate: INV, onDone: onClose });
  const h = Number(hours);
  return (
    <Modal open={open} onClose={onClose} title={entry ? "Edit time entry" : "Log time"} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!date || !(h > 0 && h <= 24) || save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <Field label="Project"><ProjectSelect value={projectId} onChange={(v) => { setProjectId(v); setTaskId(""); }} includeClosed={false} placeholder="No project (general / admin)" /></Field>
      <Field label="Task">
        <Select value={taskId} onChange={(e) => setTaskId(e.target.value)} disabled={!projectId} placeholder={projectId ? "No specific task" : "Select a project first"}
          options={(tasks.data ?? []).map((t) => ({ value: t.id, label: t.title }))} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Hours" hint="0.25 – 24"><Input type="number" step="0.25" min="0.25" max="24" value={hours} onChange={(e) => setHours(e.target.value)} /></Field>
      </div>
      <Field label="Description"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <Checkbox label="Billable" checked={billable} onChange={setBillable} />
    </Modal>
  );
}

function Timer() {
  const ws = weekStart(todayISO());
  const q = useQuery({ queryKey: ["timesheets", "mine", ws], queryFn: () => get<any[]>(`/timesheets${qs({ week_start: ws })}`) });
  const running = (q.data ?? []).find((e) => e.timer_started_at);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [taskId, setTaskId] = useState("");
  const [notes, setNotes] = useState("");
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, [running]);
  const tasks = useProjectTasks(projectId);
  const start = useAct(() => post("/timesheets/timer/start", { project_id: projectId, task_id: taskId ? Number(taskId) : null, notes }),
    { ok: "Timer started", invalidate: INV });
  const stop = useAct(() => post("/timesheets/timer/stop"), { ok: (r: any) => `Timer stopped — ${r.hours} h recorded as draft`, invalidate: INV });
  if (running) {
    const mins = Math.max(0, Math.round((Date.now() - new Date(running.timer_started_at).getTime()) / 60000));
    return (
      <Panel title="Timer running">
        <div className="flex items-center gap-4 flex-wrap">
          <span className="text-[20px] font-semibold num">{Math.floor(mins / 60)}h {String(mins % 60).padStart(2, "0")}m</span>
          <span className="text-[13px]">{running.project?.code ?? "No project"}{running.task && ` · ${running.task.title}`}{running.notes && ` — ${running.notes}`}</span>
          <div className="flex-1" />
          <Button variant="primary" icon={<Square size={13} />} disabled={stop.isPending} onClick={() => stop.mutate()}>Stop timer</Button>
        </div>
      </Panel>
    );
  }
  return (
    <Panel title="Timer">
      <div className="flex flex-wrap gap-3 items-end">
        <Field label="Project" className="w-64"><ProjectSelect value={projectId} onChange={(v) => { setProjectId(v); setTaskId(""); }} includeClosed={false} placeholder="No project" /></Field>
        <Field label="Task" className="w-64">
          <Select value={taskId} onChange={(e) => setTaskId(e.target.value)} disabled={!projectId} placeholder="—"
            options={(tasks.data ?? []).map((t) => ({ value: t.id, label: t.title }))} /></Field>
        <Field label="Description" className="w-64"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Button icon={<Play size={13} />} disabled={start.isPending} onClick={() => start.mutate()}>Start timer</Button>
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------- approvals
function Approvals() {
  const { me } = useAuth();
  const q = useQuery({ queryKey: ["timesheets", "submitted"], queryFn: () => get<any[]>("/timesheets?status=submitted") });
  const [sel, setSel] = useState<Set<any>>(new Set());
  const [dec, setDec] = useState<boolean | null>(null);
  const rows = (q.data ?? []).filter((r) => r.user_id !== me?.user.id);
  const decide = useAct(async (a: { approve: boolean; note: string }) => {
    // decide per person so each owner is notified
    const chosen = rows.filter((r) => sel.has(r.id));
    const byUser = new Map<number, number[]>();
    chosen.forEach((r) => byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r.id]));
    let n = 0;
    for (const ids of byUser.values()) n += (await post<any>("/timesheets/decide", { entry_ids: ids, approve: a.approve, note: a.note })).updated;
    return { updated: n };
  }, { ok: (r: any) => `${r.updated} entries updated`, invalidate: INV, onDone: () => { setSel(new Set()); setDec(null); } });
  const totals = new Map<string, number>();
  rows.forEach((r) => totals.set(r.user?.name ?? "?", (totals.get(r.user?.name ?? "?") ?? 0) + r.hours));
  return (
    <Panel title="Submitted timesheets" actions={<>
      <Button size="sm" disabled={!sel.size} onClick={() => setDec(true)}>Approve ({sel.size})</Button>
      <Button size="sm" variant="danger" disabled={!sel.size} onClick={() => setDec(false)}>Return ({sel.size})</Button></>}>
      {q.isLoading ? <Spinner /> : rows.length === 0 ? <Empty>No timesheets awaiting approval.</Empty> : (
        <>
          <div className="flex flex-wrap gap-3 text-[12px] mb-2">
            {[...totals].map(([n, h]) => <span key={n} className="border border-line px-2 py-0.5">{n}: <b className="num">{h.toFixed(2)} h</b></span>)}
            <Button size="sm" variant="ghost" onClick={() => setSel(new Set(rows.map((r) => r.id)))}>Select all</Button>
          </div>
          <DataTable rows={rows} selectable selected={sel} onSelect={setSel} initialSort={{ key: "user", dir: 1 }} columns={[
            { key: "user", label: "Person", sort: (r: any) => r.user?.name ?? "", render: (r: any) => r.user?.name },
            { key: "work_date", label: "Date", render: (r: any) => shortDay(r.work_date) },
            { key: "project", label: "Project", render: (r: any) => r.project?.code ?? "—" },
            { key: "task", label: "Task", render: (r: any) => r.task?.title ?? "—" },
            { key: "hours", label: "Hours", className: "num text-right", render: (r: any) => r.hours?.toFixed(2) },
            { key: "notes", label: "Description" },
          ]} />
        </>
      )}
      {dec !== null && <DecideModal open onClose={() => setDec(null)} approve={dec} busy={decide.isPending}
        title={dec ? `Approve ${sel.size} entries` : `Return ${sel.size} entries for correction`}
        onSubmit={(note) => decide.mutate({ approve: dec, note })} />}
    </Panel>
  );
}
