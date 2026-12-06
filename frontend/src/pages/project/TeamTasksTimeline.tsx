import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, ChevronDown, ChevronRight, CircleDot, Clock, OctagonAlert, Plus, X } from "lucide-react";
import { del, post } from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { Avatar, Badge, Button, Checkbox, Empty, Field, Input, Panel, Segmented, Select, Spinner, Status, cx, fmtDate, sentence, todayISO } from "../../components/ui";
import { UserSelect } from "../../components/pickers";
import { TaskFormModal, TaskTable, addDays, daysBetween, useAct, useMetaLists, useQuickTaskActions } from "./shared";
import { useProjectTasks, type TabProps } from "./OverviewTab";

// ---------------------------------------------------------------- team
export function TeamTab({ p, pid }: TabProps) {
  const { has } = useAuth();
  const { projectRoles } = useMetaLists();
  const roles = projectRoles.filter((r) => r !== "manager" || has("projects.manage_all"));
  const [f, setF] = useState({ user_id: null as number | null, project_role: "member", responsibility: "", can_approve: false });
  const inv = [["project", pid], ["projects"]];
  const add = useAct((body: any) => post(`/projects/${pid}/members`, body), { ok: "Team updated", invalidate: inv,
    onDone: () => setF({ user_id: null, project_role: "member", responsibility: "", can_approve: false }) });
  const remove = useAct((uid: number) => del(`/projects/${pid}/members/${uid}`), { ok: "Member removed", invalidate: inv });
  const members: any[] = p.members ?? [];
  return (
    <div className="space-y-6">
      <Panel title="Team" subtitle={`${members.length} ${members.length === 1 ? "person" : "people"} on this project`} pad={false}>
        <div className="overflow-x-auto">
        <table className="ds">
          <thead><tr><th>Person</th><th>Project role</th><th>Responsibility</th><th>Can approve</th><th>Added</th>{p.can_manage && <th><span className="sr-only">Actions</span></th>}</tr></thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td><span className="inline-flex items-center gap-2"><Avatar name={m.user?.name} />
                  <span><span className="font-medium">{m.user?.name}</span><span className="block text-[12.5px] text-muted">{m.user?.designation}</span></span></span></td>
                <td>
                  {p.can_manage && (m.project_role !== "manager" || has("projects.manage_all")) ? (
                    <Select aria-label={`Role of ${m.user?.name}`} className="!h-8 !w-36" value={m.project_role} options={roles.includes(m.project_role) ? roles : [m.project_role, ...roles]}
                      onChange={(e) => add.mutate({ user_id: m.user_id, project_role: e.target.value, responsibility: m.responsibility, can_approve: m.can_approve })} />
                  ) : <Badge tone={m.project_role === "manager" ? "solid" : "muted"} icon={false}>{sentence(m.project_role)}</Badge>}
                </td>
                <td className="text-[13px]">{m.responsibility || <span className="text-muted">—</span>}</td>
                <td>
                  {p.can_manage ? <Checkbox label={m.can_approve ? "Yes" : "No"} checked={!!m.can_approve}
                    onChange={(v) => add.mutate({ user_id: m.user_id, project_role: m.project_role, responsibility: m.responsibility, can_approve: v })} />
                    : m.can_approve ? "Yes" : "No"}
                </td>
                <td className="text-muted text-[12.5px] whitespace-nowrap">{fmtDate(m.added_at)}</td>
                {p.can_manage && (
                  <td className="text-right">
                    <Button size="sm" variant="ghost" disabled={remove.isPending}
                      onClick={() => confirm(`Remove ${m.user?.name} from the project team?`) && remove.mutate(m.user_id)}>Remove</Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {!members.length && <div className="p-4 text-muted text-[13px]">No team members yet.</div>}
      </Panel>
      {p.can_manage && (
        <Panel title="Add team member">
          <div className="grid md:grid-cols-2 xl:grid-cols-[1fr_180px_1fr_auto_auto] gap-3 items-end">
            <Field label="Person"><UserSelect value={f.user_id} onChange={(v) => setF({ ...f, user_id: v })} exclude={members.map((m) => m.user_id)} /></Field>
            <Field label="Project role"><Select value={f.project_role} onChange={(e) => setF({ ...f, project_role: e.target.value })} options={roles} /></Field>
            <Field label="Responsibility"><Input value={f.responsibility} onChange={(e) => setF({ ...f, responsibility: e.target.value })} /></Field>
            <div className="h-9 flex items-center"><Checkbox label="Can approve" checked={f.can_approve} onChange={(v) => setF({ ...f, can_approve: v })} /></div>
            <Button variant="primary" disabled={!f.user_id} loading={add.isPending} onClick={() => add.mutate(f)}>Add to team</Button>
          </div>
        </Panel>
      )}
      {(p.folders ?? []).length > 0 && (
        <Panel title="Mapped folders">
          <ul className="text-[13px] space-y-1 font-mono">{p.folders.map((fo: any) => <li key={fo.mapping_id}><span className="text-muted">{fo.root_name}/</span>{fo.rel_path}</li>)}</ul>
        </Panel>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- tasks
export function TasksTab({ p, pid }: TabProps) {
  const { me } = useAuth();
  const { data = [], isLoading } = useProjectTasks(pid);
  const { taskStatuses } = useMetaLists();
  const [status, setStatus] = useState("open");
  const [assignee, setAssignee] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const actions = useQuickTaskActions();
  const rows = data.filter((t) => (status === "open" ? !["approved", "completed", "cancelled"].includes(t.status) : !status || t.status === status)
    && (!assignee || (t.assignees ?? []).some((a: any) => a.id === assignee)));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-end justify-between">
        <div className="flex flex-wrap gap-3 items-end">
          <Field label="Status" className="w-44">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}
              options={[{ value: "open", label: "Open tasks" }, { value: "", label: "All tasks" }, ...taskStatuses.map((s) => ({ value: s, label: sentence(s) }))]} />
          </Field>
          <Field label="Assignee" className="w-52"><UserSelect value={assignee} onChange={setAssignee} placeholder="Anyone" /></Field>
        </div>
        {p.can_assign && <Button variant="primary" icon={<Plus size={15} />} onClick={() => setOpen(true)}>New task</Button>}
      </div>
      {isLoading ? <Spinner label="Loading tasks…" /> : (
        <TaskTable rows={rows} compact meId={me?.user.id} busy={actions.busy} onStart={(t) => actions.start.mutate(t)}
          onSubmit={(t) => actions.submit.mutate(t)} empty="No tasks match." />
      )}
      <TaskFormModal open={open} onClose={() => setOpen(false)} projectId={pid} />
    </div>
  );
}

// ---------------------------------------------------------------- timeline (Gantt)
type Zoom = "day" | "week" | "month";
type GroupBy = "phase" | "status" | "none";
const ZOOM_KEY = "ds.timeline.zoom";
/** Pixels per day for each zoom level. */
const PX: Record<Zoom, number> = { day: 34, week: 14, month: 4 };
const NAME_W = 280;
const ROW_H = 36;
/** Header: month/year band (26px) + day/week/month band (26px) + "Today" marker band (18px). */
const HEAD_H = 70;
const CLOSED_TASK = ["approved", "completed", "cancelled"];
const STATUS_ORDER = ["blocked", "revision_required", "in_progress", "submitted", "todo", "completed", "approved", "cancelled"];
const STATUS_TEXT: Record<string, string> = { todo: "To do", in_progress: "In progress", submitted: "In review", revision_required: "Revision required" };
const statusText = (s?: string) => STATUS_TEXT[s ?? ""] ?? sentence(s);
const dt = (d: string) => new Date(d + "T00:00:00");
const monthStart = (d: string) => d.slice(0, 8) + "01";
const mondayOf = (d: string) => addDays(d, -((dt(d).getDay() + 6) % 7));

type TaskBar = { key: string; id: number; label: string; start: string; end: string; status: string; overdue: boolean;
  progress: number; assignees: string[]; undatedStart: boolean };
type MsRow = { key: string; label: string; date: string; done: boolean; kind: string; overdue: boolean };
type Grp = { key: string; label: string; sub?: string; status?: string; span?: { start: string; end: string }; tasks: TaskBar[]; ms: MsRow[] };

/** Border colour as an inline style (the global `* { border-color }` rule would otherwise win over utilities). */
const bc = (token: "danger" | "warn" | "ok" | "text" | "border-strong"): CSSProperties => ({ borderColor: `var(--ds-${token})` });
const hatch = (token: "danger" | "warn", pct: number): CSSProperties =>
  ({ backgroundImage: `repeating-linear-gradient(135deg, color-mix(in srgb, var(--ds-${token}) ${pct}%, transparent) 0 2px, transparent 2px 7px)` });

/** Bar appearance per status: pattern + border + icon + text, so status never depends on colour alone. */
function barLook(b: TaskBar): { cls: string; style?: CSSProperties; icon: ReactNode; text: string } {
  if (b.status === "completed" || b.status === "approved")
    return { cls: "bg-ok-bg text-ok", style: bc("ok"), icon: <Check size={12} aria-hidden />, text: statusText(b.status) };
  if (b.status === "cancelled")
    return { cls: "bg-bg border-dashed text-muted", style: bc("border-strong"), icon: <X size={12} aria-hidden />, text: "Cancelled" };
  if (b.status === "blocked" || b.status === "revision_required")
    return { cls: "bg-danger-bg text-danger", style: { ...bc("danger"), ...hatch("danger", 35) }, icon: <OctagonAlert size={12} aria-hidden />, text: statusText(b.status) };
  if (b.status === "submitted")
    return { cls: "bg-warn-bg text-warn", style: { ...bc("warn"), ...hatch("warn", 30) }, icon: <Clock size={12} aria-hidden />, text: "In review" };
  if (b.status === "in_progress")
    return { cls: cx("bg-bg text-ink", b.overdue && "border-2"), style: bc(b.overdue ? "danger" : "text"), icon: <CircleDot size={12} aria-hidden />, text: `In progress · ${b.progress}%` };
  return { cls: cx("bg-bg text-muted", b.overdue && "border-2"), style: bc(b.overdue ? "danger" : "border-strong"), icon: null, text: "To do" };
}

export function TimelineTab({ p, pid }: TabProps) {
  const { data: tasks = [], isLoading } = useProjectTasks(pid);
  const [showDone, setShowDone] = useState(false);
  const [zoom, setZoomState] = useState<Zoom>(() => (["day", "week", "month"].includes(localStorage.getItem(ZOOM_KEY) ?? "") ? localStorage.getItem(ZOOM_KEY) as Zoom : "week"));
  const setZoom = (z: Zoom) => { setZoomState(z); try { localStorage.setItem(ZOOM_KEY, z); } catch { /* ignore */ } };
  const phases: any[] = p.phases ?? [];
  const phaseIds = new Set(phases.map((ph) => ph.id));
  const hasPhaseData = tasks.some((t) => t.phase_id && phaseIds.has(t.phase_id)) || (p.milestones ?? []).some((m: any) => m.phase_id && phaseIds.has(m.phase_id));
  const [groupBy, setGroupBy] = useState<GroupBy | null>(null);
  /** Phase grouping is offered only when tasks/milestones are linked to phases or phases have dates — never invented. */
  const canGroupByPhase = hasPhaseData || phases.some((ph) => ph.start_date || ph.end_date);
  const gb: GroupBy = groupBy === "phase" && !canGroupByPhase ? "status" : groupBy ?? (hasPhaseData ? "phase" : "status");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const today = todayISO();
  const scroller = useRef<HTMLDivElement>(null);

  const { groups, start, end, undated, phaseBars } = useMemo(() => {
    const visible = tasks.filter((t) => showDone || !CLOSED_TASK.includes(t.status));
    const dated = visible.filter((t) => t.deadline || t.start_date);
    const bars: (TaskBar & { phase_id?: number })[] = dated.map((t) => {
      const s0 = t.start_date ?? t.deadline;
      const e0 = t.deadline ?? t.start_date;
      return { key: `t${t.id}`, id: t.id, label: t.title, start: s0 <= e0 ? s0 : e0, end: s0 <= e0 ? e0 : s0, status: t.status,
        overdue: !!t.overdue, progress: t.progress ?? 0, assignees: (t.assignees ?? []).map((a: any) => a.name), undatedStart: !t.start_date, phase_id: t.phase_id };
    });
    const ms: (MsRow & { phase_id?: number })[] = (p.milestones ?? []).filter((m: any) => m.due_date).map((m: any) => ({
      key: `m${m.id}`, label: m.title, date: m.due_date, done: !!m.done, kind: m.kind ?? "milestone", overdue: !m.done && m.due_date < today, phase_id: m.phase_id }));
    const byDate = (a: TaskBar, b: TaskBar) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.end < b.end ? -1 : 1);
    const phSpan = (ph: any) => (ph.start_date || ph.end_date) ? { start: ph.start_date ?? ph.end_date, end: ph.end_date ?? ph.start_date } : undefined;
    let out: Grp[] = [];
    if (gb === "phase") {
      out = phases.map((ph) => ({ key: `ph${ph.id}`, label: ph.name, status: ph.status, span: phSpan(ph),
        tasks: bars.filter((b) => b.phase_id === ph.id).sort(byDate), ms: ms.filter((m) => m.phase_id === ph.id) }));
      const loose = { key: "nophase", label: "No phase", tasks: bars.filter((b) => !b.phase_id || !phaseIds.has(b.phase_id)).sort(byDate),
        ms: ms.filter((m) => !m.phase_id || !phaseIds.has(m.phase_id)) };
      out.push(loose);
      out = out.filter((g) => g.tasks.length || g.ms.length || g.span);
    } else {
      if (ms.length) out.push({ key: "ms", label: "Milestones", tasks: [], ms });
      if (gb === "status") {
        const st = [...new Set(bars.map((b) => b.status))].sort((a, b) => STATUS_ORDER.indexOf(a) - STATUS_ORDER.indexOf(b));
        st.forEach((s) => out.push({ key: `st-${s}`, label: statusText(s), status: s, tasks: bars.filter((b) => b.status === s).sort(byDate), ms: [] }));
      } else if (bars.length) out.push({ key: "all", label: "Tasks", tasks: [...bars].sort(byDate), ms: [] });
    }
    const phaseBars = gb === "phase" ? [] : phases.filter((ph) => phSpan(ph)).map((ph) => ({ key: `ph${ph.id}`, label: ph.name, status: ph.status, ...phSpan(ph)! }));
    const dates = [...bars.flatMap((b) => [b.start, b.end]), ...ms.map((m) => m.date), ...phases.flatMap((ph) => [ph.start_date, ph.end_date]),
      p.start_date, p.target_date, today].filter(Boolean) as string[];
    let s = dates.reduce((a, b) => (b < a ? b : a), today);
    let e = dates.reduce((a, b) => (b > a ? b : a), today);
    s = addDays(s, -7);
    e = addDays(e, 14);
    if (zoom === "week") { s = mondayOf(s); }
    if (zoom === "month") { s = monthStart(s); }
    const minDays = zoom === "day" ? 42 : zoom === "week" ? 120 : 365;
    if (daysBetween(s, e) < minDays) e = addDays(s, minDays);
    return { groups: out, start: s, end: e, undated: visible.length - dated.length, phaseBars };
  }, [p, tasks, showDone, today, gb, zoom, phases]); // eslint-disable-line react-hooks/exhaustive-deps

  const px = PX[zoom];
  const days = daysBetween(start, end) + 1;
  const width = days * px;
  const x = (d: string) => daysBetween(start, d) * px;

  // Header scale: top band (months, or years at month zoom) and bottom band (days, weeks or months).
  const { top, bottom, lines, weekends } = useMemo(() => {
    const top: { key: string; label: string; left: number; w: number }[] = [];
    const bottom: { key: string; label: string; left: number; w: number; today?: boolean }[] = [];
    const lines: number[] = [];
    const weekends: number[] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const date = dt(d);
      const isTopStart = zoom === "month" ? d.endsWith("-01-01") || d === start : d.endsWith("-01") || d === start;
      if (isTopStart) top.push({ key: d, left: x(d), w: 0, label: zoom === "month" ? String(date.getFullYear()) : date.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) });
      if (zoom === "day") {
        bottom.push({ key: d, left: x(d), w: px, label: String(date.getDate()), today: d === today });
        lines.push(x(d));
        if (date.getDay() === 5 || date.getDay() === 6) weekends.push(x(d)); // office weekend: Friday–Saturday
      } else if (zoom === "week" && date.getDay() === 1) {
        bottom.push({ key: d, left: x(d), w: 7 * px, label: date.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) });
        lines.push(x(d));
      } else if (zoom === "month" && (d.endsWith("-01") || d === start)) {
        bottom.push({ key: d, left: x(d), w: 0, label: date.toLocaleDateString("en-GB", { month: "short" }) });
        lines.push(x(d));
      }
    }
    top.forEach((t, i) => { t.w = (i + 1 < top.length ? top[i + 1].left : width) - t.left; });
    if (zoom === "month") bottom.forEach((b, i) => { b.w = (i + 1 < bottom.length ? bottom[i + 1].left : width) - b.left; });
    return { top, bottom, lines, weekends };
  }, [start, end, zoom, px, width, today]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bring today into view (about a third from the left) when the zoom or range changes.
  const todayX = x(today);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const visibleW = el.clientWidth - NAME_W;
    el.scrollLeft = Math.max(0, todayX - visibleW / 3);
  }, [zoom, start, todayX, isLoading]);
  useEffect(() => { setCollapsed(new Set()); }, [gb]);

  if (isLoading) return <Spinner label="Loading timeline…" />;
  const toggle = (k: string) => setCollapsed((c) => { const n = new Set(c); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const empty = groups.every((g) => !g.tasks.length && !g.ms.length && !g.span) && !phaseBars.length;

  const nameCell = "sticky left-0 z-20 bg-bg border-r border-line shrink-0 flex items-center gap-2 px-3 min-w-0";
  const row = "flex border-b border-line relative";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <div className="text-[13px] font-medium mb-1">Zoom</div>
            <Segmented<Zoom> ariaLabel="Timeline zoom" value={zoom} onChange={setZoom}
              options={[{ key: "day", label: "Day" }, { key: "week", label: "Week" }, { key: "month", label: "Month" }]} />
          </div>
          <Field label="Group by" className="w-44">
            <Select value={gb} onChange={(e) => setGroupBy(e.target.value as GroupBy)}
              options={[...(canGroupByPhase ? [{ value: "phase", label: "Phase" }] : []), { value: "status", label: "Status" }, { value: "none", label: "No grouping" }]} />
          </Field>
          <div className="h-9 flex items-center"><Checkbox label="Show completed tasks" checked={showDone} onChange={setShowDone} /></div>
        </div>
        <div className="text-[12.5px] text-muted text-right">
          <div>Project dates: {fmtDate(p.start_date)} – {fmtDate(p.target_date)}</div>
          {undated > 0 && <div>{undated} task{undated === 1 ? "" : "s"} without dates not shown — see the Tasks tab.</div>}
        </div>
      </div>

      {empty ? (
        <Empty>No dated tasks, phases or milestones yet. Add start dates or deadlines to tasks, or dates to phases and milestones, to plot them.</Empty>
      ) : (
        <div ref={scroller} className="border border-line rounded-sm overflow-auto bg-bg" style={{ maxHeight: "max(420px, calc(100vh - 330px))" }}
          role="region" aria-label="Project timeline" tabIndex={0}>
          <div className="relative" style={{ width: NAME_W + width }}>
            {/* header */}
            <div className="sticky top-0 z-30 flex bg-bg border-b border-line-strong">
              <div className={cx(nameCell, "z-40 flex-col !items-start justify-center text-[12.5px] font-semibold text-muted")} style={{ width: NAME_W, height: HEAD_H }}>
                {gb === "phase" ? "Phase / task" : gb === "status" ? "Status / task" : "Task"}
              </div>
              <div className="relative shrink-0" style={{ width, height: HEAD_H }}>
                {top.map((t) => (
                  <div key={t.key} className="absolute top-0 h-[26px] border-l px-2 text-[12.5px] font-semibold flex items-center overflow-clip whitespace-nowrap" style={{ left: t.left, width: t.w }}>
                    <span className="sticky left-[288px]">{t.label}</span>
                  </div>
                ))}
                {bottom.map((b) => (
                  <div key={b.key} className={cx("absolute top-[26px] h-[26px] border-l border-t border-line text-[12px] flex items-center whitespace-nowrap overflow-hidden",
                    zoom === "day" ? "justify-center" : "px-1.5", b.today ? "bg-primary text-on-primary font-semibold" : "text-muted")} style={{ left: b.left, width: b.w }}>
                    {b.label}
                  </div>
                ))}
                {todayX >= 0 && todayX <= width && (
                  <>
                    <span className="absolute top-[52px] bottom-0 w-0.5 bg-ink" style={{ left: todayX + px / 2 - 1 }} aria-hidden />
                    <span className="absolute top-[53px] bg-primary text-on-primary text-[12px] font-semibold px-1.5 rounded-sm leading-[16px]" style={{ left: todayX + px / 2 + 3 }}>Today</span>
                  </>
                )}
              </div>
            </div>

            {/* grid lines + today line (behind rows; name column covers them when scrolled) */}
            <div className="absolute bottom-0 pointer-events-none" style={{ left: NAME_W, top: HEAD_H, width }} aria-hidden>
              {weekends.map((w) => <span key={`we${w}`} className="absolute top-0 bottom-0 bg-surface" style={{ left: w, width: px }} />)}
              {lines.map((l) => <span key={l} className="absolute top-0 bottom-0 border-l border-line/70" style={{ left: l }} />)}
              {todayX >= 0 && todayX <= width && <span className="absolute top-0 bottom-0 w-0.5 bg-ink" style={{ left: todayX + px / 2 - 1 }} />}
            </div>

            {/* phases (when not grouping by phase) */}
            {phaseBars.length > 0 && (
              <>
                <div className={cx(row, "bg-surface/70")} style={{ height: 32 }}>
                  <div className={cx(nameCell, "bg-surface text-[13px] font-semibold")} style={{ width: NAME_W }}>Phases <span className="text-muted font-normal num">{phaseBars.length}</span></div>
                </div>
                {phaseBars.map((ph) => (
                  <div key={ph.key} className={row} style={{ height: ROW_H }}>
                    <div className={nameCell} style={{ width: NAME_W }}><span className="truncate text-[13px]" title={ph.label}>{ph.label}</span></div>
                    <div className="relative shrink-0" style={{ width }}>
                      <span className="absolute top-2.5 bottom-2.5 bg-surface-2 border rounded-sm"
                        title={`${ph.label}\n${fmtDate(ph.start)} – ${fmtDate(ph.end)}\nStatus: ${sentence(ph.status)}`}
                        style={{ ...bc("border-strong"), left: x(ph.start), width: Math.max(px, (daysBetween(ph.start, ph.end) + 1) * px) }} />
                      <span className="absolute top-0 bottom-0 flex items-center text-[12px] text-muted whitespace-nowrap pl-2"
                        style={{ left: x(ph.end) + px }}>{sentence(ph.status)}</span>
                    </div>
                  </div>
                ))}
              </>
            )}

            {groups.map((g) => {
              const isOpen = !collapsed.has(g.key);
              const n = g.tasks.length + g.ms.length;
              return (
                <div key={g.key}>
                  <div className={cx(row, "bg-surface/70")} style={{ height: 36 }}>
                    <div className={cx(nameCell, "bg-surface")} style={{ width: NAME_W }}>
                      <button type="button" aria-expanded={isOpen} onClick={() => toggle(g.key)}
                        className="flex items-center gap-1.5 min-w-0 text-[13px] font-semibold h-8 -ml-1 px-1 rounded-sm hover:bg-surface-2">
                        {isOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                        <span className="truncate" title={g.label}>{g.label}</span>
                        <span className="text-muted font-normal num">{n}</span>
                      </button>
                      {gb === "phase" && g.status && <span className="ml-auto shrink-0"><Status value={g.status} /></span>}
                    </div>
                    <div className="relative shrink-0" style={{ width }}>
                      {g.span && (
                        <span className="absolute top-3 bottom-3 bg-primary/80 rounded-sm"
                          title={`${g.label}\n${fmtDate(g.span.start)} – ${fmtDate(g.span.end)}${g.status ? `\nStatus: ${sentence(g.status)}` : ""}`}
                          style={{ left: x(g.span.start), width: Math.max(px, (daysBetween(g.span.start, g.span.end) + 1) * px) }} />
                      )}
                      {g.span && <span className="absolute top-0 bottom-0 flex items-center text-[12px] text-muted whitespace-nowrap pl-2" style={{ left: x(g.span.end) + px }}>
                        {fmtDate(g.span.start)} – {fmtDate(g.span.end)}</span>}
                    </div>
                  </div>
                  {isOpen && g.ms.map((m) => <MilestoneRow key={m.key} m={m} x={x} px={px} width={width} nameCell={nameCell} row={row} />)}
                  {isOpen && g.tasks.map((b) => <TaskRow key={b.key} b={b} x={x} px={px} width={width} nameCell={nameCell} row={row} />)}
                  {isOpen && n === 0 && (
                    <div className={row} style={{ height: 32 }}>
                      <div className={cx(nameCell, "text-[12.5px] text-muted")} style={{ width: NAME_W }}>No dated tasks</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ul className="flex gap-x-5 gap-y-2 text-[12.5px] text-muted flex-wrap" aria-label="Timeline legend">
        <li className="inline-flex items-center gap-1.5"><span className="w-6 h-3.5 border bg-bg rounded-sm" style={bc("border-strong")} /> To do</li>
        <li className="inline-flex items-center gap-1.5"><span className="relative w-6 h-3.5 border rounded-sm overflow-hidden bg-bg" style={bc("text")}><span className="absolute bottom-0 left-0 h-[4px] w-1/2 bg-primary" /></span><CircleDot size={12} aria-hidden /> In progress (underline = % done)</li>
        <li className="inline-flex items-center gap-1.5"><span className="w-6 h-3.5 border bg-warn-bg rounded-sm" style={{ ...bc("warn"), ...hatch("warn", 30) }} /><Clock size={12} aria-hidden /> In review</li>
        <li className="inline-flex items-center gap-1.5"><span className="w-6 h-3.5 border bg-danger-bg rounded-sm" style={{ ...bc("danger"), ...hatch("danger", 35) }} /><OctagonAlert size={12} aria-hidden /> Blocked / revision</li>
        <li className="inline-flex items-center gap-1.5"><span className="w-6 h-3.5 border-2 bg-bg rounded-sm" style={bc("danger")} /><AlertTriangle size={12} aria-hidden /> Overdue</li>
        <li className="inline-flex items-center gap-1.5"><span className="w-6 h-3.5 border bg-ok-bg rounded-sm" style={bc("ok")} /><Check size={12} aria-hidden /> Completed / approved</li>
        <li className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 border bg-bg rotate-45" style={bc("text")} /> Milestone (filled = done)</li>
        <li className="inline-flex items-center gap-1.5"><span className="w-0.5 h-3.5 bg-ink" /> Today</li>
      </ul>
    </div>
  );
}

type RowProps = { x: (d: string) => number; px: number; width: number; nameCell: string; row: string };

function TaskRow({ b, x, px, width, nameCell, row }: { b: TaskBar } & RowProps) {
  const look = barLook(b);
  const left = x(b.start);
  const w = Math.max(px, (daysBetween(b.start, b.end) + 1) * px);
  const dates = b.start === b.end ? `Due ${fmtDate(b.end)}` : `${fmtDate(b.start)} – ${fmtDate(b.end)}`;
  const tip = [b.label, dates, `Assignees: ${b.assignees.length ? b.assignees.join(", ") : "Unassigned"}`,
    `Status: ${statusText(b.status)}${b.status === "in_progress" ? ` (${b.progress}%)` : ""}`, b.overdue ? "Overdue" : "", b.undatedStart ? "No start date set — shown on its deadline" : ""]
    .filter(Boolean).join("\n");
  return (
    <div className={cx(row, "hover:bg-surface/60 group")} style={{ height: ROW_H }}>
      <div className={cx(nameCell, "group-hover:bg-surface")} style={{ width: NAME_W }}>
        <Link to={`/tasks/${b.id}`} className={cx("truncate text-[13px] hover:underline", b.status === "cancelled" && "line-through text-muted")} title={b.label} tabIndex={-1}>{b.label}</Link>
        {b.overdue && <span className="ml-auto shrink-0 text-danger inline-flex items-center gap-1 text-[12px]"><AlertTriangle size={12} aria-hidden />Overdue</span>}
        {!b.overdue && b.assignees.length > 0 && (
          <span className="ml-auto shrink-0 flex gap-0.5">{b.assignees.slice(0, 3).map((a) => <Avatar key={a} name={a} size={20} />)}</span>
        )}
      </div>
      <div className="relative shrink-0" style={{ width }}>
        <Link to={`/tasks/${b.id}`} title={tip} aria-label={tip.replace(/\n/g, ". ")}
          className={cx("absolute top-[7px] bottom-[7px] rounded-sm border overflow-hidden flex items-center gap-1 px-1.5 text-[12px] font-medium whitespace-nowrap hover:shadow-sm focus-visible:z-10", look.cls)}
          style={{ left, width: w, ...look.style }}>
          {b.status === "in_progress" && <span className="absolute bottom-0 left-0 h-[5px] bg-primary" style={{ width: `${b.progress}%` }} aria-hidden />}
          {w >= 110 && <span className="relative flex items-center gap-1 truncate">{look.icon}<span className="truncate">{look.text}</span></span>}
        </Link>
        <span className="absolute top-0 bottom-0 flex items-center gap-1 pl-2 text-[12px] text-muted whitespace-nowrap pointer-events-none" style={{ left: left + w }}>
          {w < 110 && <>{look.icon}{look.text}</>}
          {b.overdue && <span className="text-danger inline-flex items-center gap-1">{w < 110 && "·"} <AlertTriangle size={12} aria-hidden />overdue</span>}
        </span>
      </div>
    </div>
  );
}

function MilestoneRow({ m, x, px, width, nameCell, row }: { m: MsRow } & RowProps) {
  const cxp = x(m.date) + px / 2;
  const state = m.done ? "Done" : m.overdue ? "Overdue" : "Upcoming";
  const tip = `${m.label}\n${sentence(m.kind)} · ${fmtDate(m.date)}\n${state}`;
  return (
    <div className={row} style={{ height: ROW_H }}>
      <div className={nameCell} style={{ width: NAME_W }}>
        <span className={cx("w-2.5 h-2.5 rotate-45 border shrink-0", m.done ? "bg-ink" : "bg-bg")} style={bc(m.overdue ? "danger" : "text")} aria-hidden />
        <span className="truncate text-[13px]" title={m.label}>{m.label}</span>
        <span className={cx("ml-auto shrink-0 text-[12px]", m.overdue ? "text-danger" : "text-muted")}>{state}</span>
      </div>
      <div className="relative shrink-0" style={{ width }}>
        <span role="img" aria-label={tip.replace(/\n/g, ". ")} title={tip}
          className={cx("absolute top-1/2 w-3.5 h-3.5 rotate-45 -translate-x-1/2 -translate-y-1/2 border-2 z-10",
            m.done ? "bg-ink" : m.overdue ? "bg-danger-bg" : "bg-bg")}
          style={{ ...bc(m.overdue ? "danger" : "text"), left: cxp }} />
        <span className={cx("absolute top-0 bottom-0 flex items-center gap-1 pl-3 text-[12px] whitespace-nowrap", m.overdue ? "text-danger" : "text-ink")} style={{ left: cxp }}>
          {m.done && <Check size={12} aria-hidden />}{m.overdue && <AlertTriangle size={12} aria-hidden />}
          <span className="font-medium">{m.label}</span><span className="text-muted">· {fmtDate(m.date)}</span>
        </span>
      </div>
    </div>
  );
}
