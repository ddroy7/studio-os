import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, ArrowLeftRight, CalendarClock, CheckCircle2, ChevronDown, ChevronUp, Clock, FolderKanban, HardHat,
  Handshake, Inbox, MessageSquare, Plane, RotateCcw, SlidersHorizontal, Timer, UserCheck,
} from "lucide-react";
import { get, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useLiveEvent } from "../hooks/useLive";
import {
  Badge, Button, Checkbox, Empty, ErrorBox, IconButton, Page, PageHeader, Panel, Progress, Select, Spinner, Stat, Status, Tabs,
  cx, fmtDate, fmtDateTime, fmtSize, fmtTime, sentence,
} from "../components/ui";
import { TaskTable, useAct, useQuickTaskActions } from "./project/shared";

const ICON = 15;

export default function Dashboard() {
  const { has, me } = useAuth();
  const admin = has("reports.view");
  const [mode, setMode] = useState<"office" | "me">(admin ? "office" : "me");
  const qc = useQueryClient();
  useLiveEvent("notification", () => qc.invalidateQueries({ queryKey: ["dashboard"] }));
  const layout = useDashLayout(adminSections(has("audit.view")));
  const name = me?.employee?.preferred_name || me?.employee?.full_name || me?.user.username;
  const office = admin && mode === "office";
  return (
    <>
      <PageHeader title={office ? "Office overview" : `Good ${greeting()}, ${name}`}
        subtitle={new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka" })}
        actions={office ? <CustomizeMenu layout={layout} /> : undefined} />
      {admin && (
        <div className="px-6 bg-bg">
          <Tabs tabs={[{ key: "office", label: "Office overview" }, { key: "me", label: "My work" }]} value={mode} onChange={setMode} />
        </div>
      )}
      {office ? <AdminDashboard layout={layout} /> : <EmployeeDashboard />}
    </>
  );
}

const greeting = () => {
  const h = Number(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Dhaka" }));
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
};

// ================================================================ admin layout (show / hide / reorder, per browser)
type Col = "top" | "main" | "side";
type SectionDef = { key: string; label: string; col: Col };

function adminSections(audit: boolean): SectionDef[] {
  return [
    { key: "stats", label: "Key figures", col: "top" },
    { key: "projects", label: "Project progress", col: "main" },
    { key: "departments", label: "Department workload", col: "main" },
    { key: "workload", label: "Team workload", col: "main" },
    ...(audit ? [{ key: "activity", label: "Recent activity", col: "main" as Col }] : []),
    { key: "files", label: "Recent file changes", col: "main" },
    { key: "attendance", label: "Attendance today", col: "side" },
    { key: "deadlines", label: "Upcoming deadlines", col: "side" },
    { key: "meetings", label: "Client meetings and site visits", col: "side" },
    { key: "system", label: "Storage and backup", col: "side" },
  ];
}

const LAYOUT_KEY = "studioos.dashboard.office.layout";
type LayoutState = { order: string[]; hidden: string[] };
type Layout = ReturnType<typeof useDashLayout>;

function readLayout(): LayoutState | null {
  try {
    const s = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "null");
    if (s && Array.isArray(s.order) && Array.isArray(s.hidden)) return s;
  } catch { /* storage unavailable or corrupt */ }
  return null;
}

function useDashLayout(defs: SectionDef[]) {
  const [state, setState] = useState<LayoutState>(() => readLayout() ?? { order: [], hidden: [] });
  useEffect(() => {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(state)); } catch { /* storage unavailable */ }
  }, [state]);
  const keys = defs.map((d) => d.key);
  // Saved order first (known keys only), then any sections added since the layout was saved.
  const order = [...state.order.filter((k) => keys.includes(k)), ...keys.filter((k) => !state.order.includes(k))];
  const sorted = order.map((k) => defs.find((d) => d.key === k)!);
  const hidden = new Set(state.hidden);
  const toggle = (key: string, show: boolean) =>
    setState((s) => ({ order, hidden: show ? s.hidden.filter((k) => k !== key) : [...new Set([...s.hidden, key])] }));
  const move = (key: string, dir: -1 | 1) => {
    const col = defs.find((d) => d.key === key)?.col;
    const same = order.filter((k) => defs.find((d) => d.key === k)?.col === col);
    const i = same.indexOf(key);
    const j = i + dir;
    if (j < 0 || j >= same.length) return;
    const next = [...order];
    const a = next.indexOf(same[i]), b = next.indexOf(same[j]);
    [next[a], next[b]] = [next[b], next[a]];
    setState((s) => ({ ...s, order: next }));
  };
  const reset = () => setState({ order: [], hidden: [] });
  const visible = (col: Col) => sorted.filter((d) => d.col === col && !hidden.has(d.key));
  return { sorted, hidden, toggle, move, reset, visible };
}

function CustomizeMenu({ layout }: { layout: Layout }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.querySelector("button")?.focus(); } };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [open]);
  const groups: { col: Col; label: string }[] = [
    { col: "top", label: "Top" }, { col: "main", label: "Main column" }, { col: "side", label: "Side column" },
  ];
  return (
    <div className="relative" ref={box}>
      <span ref={btn}>
        <Button icon={<SlidersHorizontal size={ICON} aria-hidden />} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
          Customize
        </Button>
      </span>
      {open && (
        <div id={id} role="group" aria-label="Customize dashboard sections"
          className="absolute right-0 top-full mt-2 z-40 w-[340px] max-w-[90vw] bg-bg border border-line-strong rounded-sm shadow-lg">
          <div className="px-4 py-3 border-b border-line">
            <div className="t-section">Dashboard sections</div>
            <div className="t-small text-muted">Show, hide and reorder sections. Saved in this browser only.</div>
          </div>
          <div className="px-4 py-2 space-y-3 max-h-[60vh] overflow-y-auto">
            {groups.map((g) => {
              const items = layout.sorted.filter((d) => d.col === g.col);
              if (!items.length) return null;
              return (
                <div key={g.col}>
                  <div className="label-caps mb-1">{g.label}</div>
                  <ul>
                    {items.map((d, i) => (
                      <li key={d.key} className="flex items-center gap-1">
                        <span className="flex-1 min-w-0">
                          <Checkbox label={d.label} checked={!layout.hidden.has(d.key)} onChange={(v) => layout.toggle(d.key, v)} />
                        </span>
                        {items.length > 1 && (
                          <>
                            <IconButton label={`Move ${d.label.toLowerCase()} up`} disabled={i === 0} onClick={() => layout.move(d.key, -1)}
                              className="disabled:opacity-30 disabled:pointer-events-none"><ChevronUp size={ICON} /></IconButton>
                            <IconButton label={`Move ${d.label.toLowerCase()} down`} disabled={i === items.length - 1} onClick={() => layout.move(d.key, 1)}
                              className="disabled:opacity-30 disabled:pointer-events-none"><ChevronDown size={ICON} /></IconButton>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <div className="px-4 py-3 border-t border-line flex justify-between gap-2">
            <Button variant="ghost" icon={<RotateCcw size={14} aria-hidden />} onClick={layout.reset}>Reset to default</Button>
            <Button variant="primary" onClick={() => { setOpen(false); btn.current?.querySelector("button")?.focus(); }}>Done</Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ================================================================ admin / PM
function AdminDashboard({ layout }: { layout: Layout }) {
  const { has } = useAuth();
  const { data: d, isLoading, error } = useQuery({ queryKey: ["dashboard", "admin"], queryFn: () => get<any>("/dashboard/admin"), refetchInterval: 60_000 });
  const audit = useQuery({ queryKey: ["dashboard", "audit"], queryFn: () => get<any[]>("/audit?limit=12"), enabled: has("audit.view") });
  if (isLoading) return <Page><Spinner /></Page>;
  if (error || !d) return <Page><ErrorBox error={error ?? "Unavailable"} /></Page>;
  const c = d.counts ?? {};
  const today: string = d.today;
  const projById = new Map<number, any>((d.project_progress ?? []).map((p: any) => [p.id, p]));

  const render: Record<string, () => ReactNode> = {
    stats: () => <AdminStats c={c} />,
    projects: () => <ProjectProgress rows={d.project_progress ?? []} today={today} />,
    workload: () => <Workload rows={d.workload ?? []} />,
    departments: () => <DepartmentWorkload rows={d.department_workload ?? []} />,
    activity: () => (
      <Panel title="Recent activity" pad={false} actions={<Link to="/activity" className="t-small underline">Open activity log</Link>}>
        <ul className="divide-y divide-line">
          {(audit.data ?? []).map((a: any) => (
            <li key={a.id} className="px-4 py-2 t-small flex gap-3 min-w-0">
              <span className="text-muted whitespace-nowrap w-28 shrink-0 num">{fmtDateTime(a.at)}</span>
              <span className="w-36 shrink-0 truncate">{a.user || "System"}</span>
              <span className="min-w-0 truncate" title={a.summary}><span className="font-mono text-[12px] text-muted mr-1.5">{a.action}</span>{a.summary}</span>
            </li>
          ))}
          {audit.isLoading && <li className="px-4"><Spinner /></li>}
          {!audit.isLoading && !(audit.data ?? []).length && <li className="px-4 py-3 text-muted t-small">No activity yet.</li>}
        </ul>
      </Panel>
    ),
    files: () => <Panel title="Recent file changes" pad={false}><RecentFiles rows={d.recent_files} projById={projById} /></Panel>,
    attendance: () => <OfficeAttendance c={c} />,
    deadlines: () => <UpcomingDeadlines rows={d.upcoming_deadlines ?? []} today={today} projById={projById} />,
    meetings: () => <ClientMeetings meetings={d.client_meetings ?? []} visits={d.site_visits ?? []} />,
    system: () => <SystemStatus />,
  };
  const top = layout.visible("top");
  const main = layout.visible("main");
  const side = layout.visible("side");
  return (
    <Page>
      {top.map((s) => <div key={s.key}>{render[s.key]()}</div>)}
      {!top.length && !main.length && !side.length && <Empty>All dashboard sections are hidden. Use Customize to show them again.</Empty>}
      {(main.length > 0 || side.length > 0) && (
        <div className={cx("grid gap-6 items-start", main.length > 0 && side.length > 0 && "xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px]")}>
          {main.length > 0 && <div className="space-y-6 min-w-0">{main.map((s) => <div key={s.key}>{render[s.key]()}</div>)}</div>}
          {side.length > 0 && (
            <div className={cx("min-w-0", main.length ? "space-y-6" : "grid gap-6 md:grid-cols-2 2xl:grid-cols-4 items-start")}>
              {side.map((s) => <div key={s.key}>{render[s.key]()}</div>)}
            </div>
          )}
        </div>
      )}
    </Page>
  );
}

function AdminStats({ c }: { c: any }) {
  const n = (v: any) => Number(v ?? 0);
  const pendingApprovals = n(c.pending_leave) + n(c.awaiting_review) + n(c.pending_drawing_approvals);
  const parts = [
    n(c.awaiting_review) && `${c.awaiting_review} review${n(c.awaiting_review) === 1 ? "" : "s"}`,
    n(c.pending_leave) && `${c.pending_leave} leave`,
    n(c.pending_drawing_approvals) && `${c.pending_drawing_approvals} drawing/transmittal`,
  ].filter(Boolean);
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 min-[1800px]:grid-cols-8 gap-3">
      <Stat label="Active projects" value={n(c.projects_active)} to="/projects" icon={<FolderKanban size={ICON} />}
        hint={`${n(c.projects_on_hold)} on hold · ${n(c.projects_completed)} completed`} />
      <Stat label="Overdue tasks" value={n(c.overdue_tasks)} tone={n(c.overdue_tasks) ? "danger" : undefined} to="/my-tasks"
        icon={<AlertTriangle size={ICON} />} hint={n(c.overdue_tasks) ? "Open tasks past their deadline" : "Nothing past deadline"} />
      <Stat label="Awaiting review" value={n(c.awaiting_review)} tone={n(c.awaiting_review) ? "warn" : undefined} to="/approvals"
        icon={<Clock size={ICON} />} hint="Submitted deliverables" />
      <Stat label="Pending approvals" value={pendingApprovals} tone={pendingApprovals ? "warn" : undefined} to="/approvals"
        icon={<Inbox size={ICON} />} hint={parts.length ? parts.join(" · ") : "Nothing waiting"} />
      <Stat label="Present today" value={`${n(c.present_today)} / ${n(c.employees_active)}`} to="/attendance"
        icon={<UserCheck size={ICON} />} hint="Checked in of active staff" />
      <Stat label="On leave today" value={n(c.on_leave_today)} to="/leave" icon={<Plane size={ICON} />} hint="Approved leave" />
      <Stat label="Pending leave" value={n(c.pending_leave)} tone={n(c.pending_leave) ? "warn" : undefined} to="/approvals"
        icon={<CalendarClock size={ICON} />} hint="Requests to decide" />
      <Stat label="Unacknowledged transfers" value={n(c.unacknowledged_transfers)} tone={n(c.unacknowledged_transfers) ? "warn" : undefined}
        to="/transfers" icon={<ArrowLeftRight size={ICON} />} hint="Recipients yet to acknowledge" />
    </div>
  );
}

function ProjectProgress({ rows, today }: { rows: any[]; today: string }) {
  return (
    <Panel title="Project progress" subtitle="Active, on-hold and proposal projects, earliest target first" pad={false}
      actions={<Link to="/projects" className="t-small underline">All projects</Link>}>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="ds">
            <thead><tr><th>Project</th><th className="hidden 2xl:table-cell">Phase</th><th className="w-[180px]">Progress</th>
              <th className="text-right">Tasks done</th><th>Target</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((p) => {
                const done = (p.progress ?? 0) >= 100 || p.status === "completed";
                const overdue = !!p.target_date && p.target_date < today && !done;
                return (
                  <tr key={p.id}>
                    <td className="min-w-[240px]">
                      <div className="flex items-center gap-3">
                        {p.cover_url ? <img src={p.cover_url} alt="" loading="lazy" className="h-9 w-14 object-cover rounded-sm shrink-0 border border-line" />
                          : <span className="h-9 w-14 rounded-sm bg-surface-2 shrink-0" aria-hidden />}
                        <span className="min-w-0">
                          <Link to={`/projects/${p.id}`} className="hover:underline font-medium">{p.name}</Link>
                          <span className="block font-mono text-[12px] text-muted">{p.code}<span className="2xl:hidden">{p.phase ? ` · ${p.phase}` : ""}</span></span>
                        </span>
                      </div>
                    </td>
                    <td className="hidden 2xl:table-cell t-small">{p.phase || "—"}</td>
                    <td><Progress value={p.progress ?? 0} showValue tone="auto" overdue={overdue} label={`${p.code} progress`} /></td>
                    <td className="text-right num whitespace-nowrap">{p.tasks_done} / {p.tasks_total}</td>
                    <td className="whitespace-nowrap">
                      <span className={cx("num", overdue && "text-danger font-medium")}>{fmtDate(p.target_date)}</span>
                      {overdue && <span className="block"><Badge tone="danger">Past target</Badge></span>}
                    </td>
                    <td><Status value={p.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="px-4 py-3 text-muted t-small">No active projects.</div>}
    </Panel>
  );
}

function DepartmentWorkload({ rows }: { rows: any[] }) {
  return (
    <Panel title="Department workload" subtitle="Next 14 days: open tasks and estimated hours left against each department's capacity" pad={false}
      actions={<Link to="/employees" className="t-small underline">People</Link>}>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="ds">
            <thead><tr><th>Department</th><th className="text-right">People</th><th className="text-right">Open tasks</th>
              <th className="text-right">Due soon</th><th className="text-right">Overdue</th>
              <th className="text-right whitespace-nowrap">Hours left / capacity</th><th className="w-[220px]">Planned load</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const pct = r.load_pct; const known = pct != null; const over = known && pct > 100; const near = known && !over && pct > 80;
                return (
                  <tr key={r.department}>
                    <td className="font-medium whitespace-nowrap">{r.department}</td>
                    <td className="text-right num">{r.people}</td>
                    <td className="text-right num">{r.active_tasks}</td>
                    <td className="text-right num">{r.upcoming_deadlines}</td>
                    <td className={cx("text-right num", r.overdue > 0 && "text-danger font-semibold")}>{r.overdue}</td>
                    <td className="text-right num whitespace-nowrap">{r.estimated_remaining_hours} h <span className="text-muted">/ {r.capacity_hours} h</span></td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-surface-2 rounded-full overflow-hidden min-w-[60px]" role="progressbar" aria-valuemin={0} aria-valuemax={100}
                          aria-valuenow={known ? Math.min(100, pct) : undefined} aria-label={`${r.department} planned load`}>
                          <div className={cx("h-full rounded-full", over ? "bg-danger" : near ? "bg-warn" : "bg-primary")} style={{ width: `${Math.min(100, known ? pct : 0)}%` }} />
                        </div>
                        <span className={cx("t-small num w-11 text-right shrink-0", over ? "text-danger font-semibold" : near ? "text-warn font-medium" : "text-muted")}>{known ? `${pct}%` : "—"}</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="px-4 py-3 text-muted t-small">No departments with assigned work.</div>}
    </Panel>
  );
}

function Workload({ rows }: { rows: any[] }) {
  return (
    <Panel title="Team workload" subtitle="Planning view for the next 14 days: estimated hours left against configured capacity" pad={false}>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="ds">
            <thead><tr><th>Person</th><th className="hidden 2xl:table-cell">Projects</th><th className="text-right">Open tasks</th>
              <th className="text-right">Due soon</th><th className="text-right">Overdue</th>
              <th className="text-right whitespace-nowrap">Hours left / capacity</th><th className="w-[200px]">Planned load</th></tr></thead>
            <tbody>
              {rows.map((w) => <WorkloadRow key={w.user?.id} w={w} />)}
            </tbody>
          </table>
        </div>
      ) : <div className="px-4 py-3 text-muted t-small">No active people.</div>}
      <div className="px-4 py-2 t-small text-muted border-t border-line">
        Workload compares estimated remaining hours with configured capacity. It is a planning aid, not a performance measure.
      </div>
    </Panel>
  );
}

function WorkloadRow({ w }: { w: any }) {
  const pct = w.load_pct;
  const known = pct != null;
  const over = known && pct > 100;
  const near = known && !over && pct > 80;
  return (
    <tr>
      <td className="min-w-[160px]">
        <span className="font-medium">{w.user?.name}</span>
        <span className="block t-small text-muted">{w.user?.designation || "—"}</span>
      </td>
      <td className="hidden 2xl:table-cell text-[12px] font-mono">{(w.projects ?? []).join(", ") || "—"}</td>
      <td className="text-right num">{w.active_tasks}</td>
      <td className="text-right num">{w.upcoming_deadlines}</td>
      <td className={cx("text-right num", w.overdue > 0 && "text-danger font-semibold")}>
        {w.overdue > 0 && <AlertTriangle size={12} className="inline mr-1 -mt-0.5" aria-hidden />}{w.overdue}
      </td>
      <td className="text-right num whitespace-nowrap">{w.estimated_remaining_hours} h <span className="text-muted">/ {w.capacity_hours} h</span></td>
      <td>
        <div className="flex items-center gap-2">
          <div className="flex-1 h-2 bg-surface-2 rounded-full overflow-hidden min-w-[60px]" role="progressbar" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={known ? Math.min(100, pct) : undefined} aria-label={`${w.user?.name} planned load`}>
            <div className={cx("h-full rounded-full", over ? "bg-danger" : near ? "bg-warn" : "bg-primary")} style={{ width: `${Math.min(100, known ? pct : 0)}%` }} />
          </div>
          <span className={cx("t-small num w-11 text-right shrink-0", over ? "text-danger font-semibold" : near ? "text-warn font-medium" : "text-muted")}>
            {known ? `${pct}%` : "—"}
          </span>
        </div>
        {(over || near) && <span className={cx("text-[12px] inline-flex items-center gap-1", over ? "text-danger" : "text-warn")}>
          {over ? <AlertTriangle size={12} aria-hidden /> : <Clock size={12} aria-hidden />}{over ? "Over capacity" : "Near capacity"}
        </span>}
      </td>
    </tr>
  );
}

function OfficeAttendance({ c }: { c: any }) {
  const active = Number(c.employees_active ?? 0);
  const present = Number(c.present_today ?? 0);
  const leave = Number(c.on_leave_today ?? 0);
  const rest = Math.max(0, active - present - leave);
  const seg = [
    { label: "Checked in", n: present, cls: "bg-primary" },
    { label: "On leave", n: leave, cls: "bg-line-strong" },
    { label: "Not checked in", n: rest, cls: "bg-surface-2 border border-line-strong" },
  ];
  const total = Math.max(1, present + leave + rest);
  return (
    <Panel title="Attendance today" actions={<Link to="/attendance" className="t-small underline">Team attendance</Link>}>
      <div className="space-y-3">
        <div className="flex h-3 rounded-full overflow-hidden bg-bg border border-line-strong" aria-hidden>
          {seg.map((s) => s.n > 0 && <div key={s.label} className={s.cls.replace(/ border.*$/, "")} style={{ width: `${(100 * s.n) / total}%` }} />)}
        </div>
        <ul className="space-y-1 t-small" aria-label={`Attendance today, ${active} active staff`}>
          {seg.map((s) => (
            <li key={s.label} className="flex items-center gap-2">
              <span className={cx("inline-block h-2.5 w-2.5 rounded-full shrink-0", s.cls)} aria-hidden />
              <span className="text-muted flex-1">{s.label}</span>
              <span className="font-semibold num text-[14px]">{s.n}</span>
            </li>
          ))}
        </ul>
        <div className="border-t border-line pt-3">
          <div className="text-[13px] font-medium mb-2">Your attendance</div>
          <CheckIn />
        </div>
      </div>
    </Panel>
  );
}

function UpcomingDeadlines({ rows, today, projById }: { rows: any[]; today: string; projById: Map<number, any> }) {
  return (
    <Panel title="Upcoming deadlines" subtitle="Open tasks due in the next 7 days">
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map((t) => (
            <li key={t.id} className="t-small">
              <div className="flex justify-between gap-2 items-start">
                <Link to={`/tasks/${t.id}`} className="hover:underline font-medium text-[13.5px] min-w-0 truncate">{t.title}</Link>
                {t.deadline === today ? <Badge tone="warn">Due today</Badge> : <span className="num whitespace-nowrap text-muted">{fmtDate(t.deadline)}</span>}
              </div>
              <div className="text-muted truncate">{projById.get(t.project_id)?.code ?? ""}{projById.get(t.project_id) ? " · " : ""}{(t.assignees ?? []).join(", ") || "Unassigned"}</div>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted t-small">No deadlines in the next week.</p>}
    </Panel>
  );
}

function ClientMeetings({ meetings, visits }: { meetings: any[]; visits: any[] }) {
  const rows = [...meetings.map((m) => ({ ...m, k: "client" })), ...visits.map((m) => ({ ...m, k: "site" }))]
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return (
    <Panel title="Client meetings and site visits" subtitle="Next 14 days" actions={<Link to="/calendar" className="t-small underline">Calendar</Link>}>
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map((m) => (
            <li key={m.id} className="t-small">
              <Link to={`/calendar?meeting=${m.id}`} className="hover:underline font-medium text-[13.5px] block truncate">{m.title}</Link>
              <div className="flex items-center gap-2 text-muted">
                <Badge icon={m.k === "site" ? <HardHat size={12} aria-hidden /> : <Handshake size={12} aria-hidden />}>{m.k === "site" ? "Site visit" : "Client meeting"}</Badge>
                <span className="num">{fmtDateTime(m.starts_at)}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted t-small">Nothing scheduled in the next 14 days.</p>}
    </Panel>
  );
}

function RecentFiles({ rows = [], projById }: { rows?: any[]; projById: Map<number, any> }) {
  if (!rows.length) return <div className="px-4 py-3 text-muted t-small">No recent file changes.</div>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((f) => (
        <li key={f.id} className="px-4 py-2 t-small flex gap-3 items-center min-w-0">
          <span className="text-muted whitespace-nowrap w-28 shrink-0 num">{fmtDateTime(f.at)}</span>
          <Badge>{sentence(f.change || "seen")}</Badge>
          <Link to={`/files?file=${f.id}`} className="hover:underline truncate min-w-0">{f.name}</Link>
          {f.project_id && <span className="text-[12px] text-muted font-mono ml-auto shrink-0">{projById.get(f.project_id)?.code ?? `#${f.project_id}`}</span>}
        </li>
      ))}
    </ul>
  );
}

function SystemStatus() {
  const { has } = useAuth();
  const health = useQuery({ queryKey: ["health"], queryFn: () => get<any>("/health"), refetchInterval: 120_000 });
  const roots = useQuery({ queryKey: ["dashboard", "storage-roots"], queryFn: () => get<any[]>("/storage/roots"), enabled: has("storage.manage") });
  const backups = useQuery({ queryKey: ["dashboard", "backups"], queryFn: () => get<any[]>("/backups"), enabled: has("backup.manage") });
  const last = backups.data?.[0];
  return (
    <Panel title="Storage and backup">
      <ul className="space-y-3 t-small">
        <li className="flex justify-between gap-2 items-center"><span>Server</span>
          {health.data ? <Badge tone="ok">{sentence(health.data.status)} · v{health.data.version}</Badge> : health.error ? <Badge tone="danger">Unreachable</Badge> : <span className="text-muted">Checking…</span>}</li>
        {has("storage.manage") ? (roots.data ?? []).map((r) => (
          <li key={r.id}>
            <div className="flex justify-between gap-2 items-center">
              <Link to="/storage" className="hover:underline truncate font-medium">{r.name}</Link><Status value={r.status} />
            </div>
            <div className="text-muted">{r.file_count} files · scanned {fmtDateTime(r.last_scan_at)}</div>
          </li>
        )) : <li className="text-muted">Storage root details are visible to storage administrators.</li>}
        {has("backup.manage") ? (
          <li>
            <div className="flex justify-between gap-2 items-center">
              <Link to="/backup" className="hover:underline font-medium">Last backup</Link>
              {last ? <Status value={last.status} /> : <Badge tone="danger">None yet</Badge>}
            </div>
            {last && <div className="text-muted">{fmtDateTime(last.created_at)} · {fmtSize(last.size)}</div>}
          </li>
        ) : <li className="text-muted">Backup status is visible to backup administrators.</li>}
      </ul>
    </Panel>
  );
}

// ================================================================ attendance check-in (own)
function CheckIn({ att: given }: { att?: any }) {
  const own = useQuery({ queryKey: ["dashboard", "attendance-today"], queryFn: () => get<any>("/attendance/today"), enabled: given === undefined });
  const att = given !== undefined ? given : own.data;
  const [mode, setMode] = useState("office");
  const inv = [["dashboard"], ["attendance"]];
  const checkIn = useAct(() => post("/attendance/check-in", { mode, note: "" }), { ok: "Checked in", invalidate: inv });
  const checkOut = useAct(() => post("/attendance/check-out"), { ok: "Checked out", invalidate: inv });
  if (given === undefined && own.isLoading) return <Spinner />;
  if (!att?.check_in) {
    return (
      <div className="flex gap-2 items-center flex-wrap">
        <Select aria-label="Work mode" value={mode} onChange={(e) => setMode(e.target.value)} options={["office", "remote", "site"]} className="!w-32" />
        <Button variant="primary" loading={checkIn.isPending} onClick={() => checkIn.mutate(undefined)}>Check in</Button>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-2">
      <div>
        <div>In <strong className="num">{fmtTime(att.check_in)}</strong>{att.check_out && <> · Out <strong className="num">{fmtTime(att.check_out)}</strong></>}</div>
        <div className="t-small text-muted">{sentence(att.mode)}</div>
      </div>
      {!att.check_out ? <Button loading={checkOut.isPending} onClick={() => checkOut.mutate(undefined)}>Check out</Button> : <Badge tone="ok">Day closed</Badge>}
    </div>
  );
}

// ================================================================ employee
function EmployeeDashboard() {
  const { me } = useAuth();
  const { data: d, isLoading, error } = useQuery({ queryKey: ["dashboard", "me"], queryFn: () => get<any>("/dashboard/me"), refetchInterval: 60_000 });
  const actions = useQuickTaskActions();
  if (isLoading) return <Page><Spinner /></Page>;
  if (error || !d) return <Page><ErrorBox error={error ?? "Unavailable"} /></Page>;
  const t = d.tasks ?? {};
  const L = (k: string): any[] => t[k] ?? [];
  const todayRows = [...L("overdue"), ...L("today")];
  const soon = [...L("upcoming"), ...L("no_deadline")];
  const taskProps = { meId: me?.user.id, compact: false, busy: actions.busy, onStart: (x: any) => actions.start.mutate(x), onSubmit: (x: any) => actions.submit.mutate(x) };
  const transfers: any[] = d.incoming_transfers ?? [];
  const ackNeeded = transfers.filter((x) => x.ack_required && !x.acknowledged).length;
  const meetings: any[] = d.meetings ?? [];
  const files: any[] = d.recent_files ?? [];
  const projects: any[] = d.projects ?? [];
  const weekOf = d.timesheet_week?.week_start ? `Week of ${fmtDate(d.timesheet_week.week_start)}` : "This week";

  // Empty sections collapse into one "all clear" line instead of many empty boxes.
  const clear: string[] = [];
  if (!L("overdue").length) clear.push("nothing overdue");
  if (!L("today").length) clear.push("nothing due today");
  if (!L("revision").length) clear.push("no revisions requested");
  if (!soon.length) clear.push("no upcoming deadlines");
  if (!L("submitted").length) clear.push("nothing waiting for review");
  if (!meetings.length) clear.push("no upcoming meetings");
  if (!transfers.length) clear.push("no incoming transfers");
  const allClear = clear.length === 7;
  const anyTasks = todayRows.length + L("revision").length + soon.length + L("submitted").length + L("to_review").length > 0;

  return (
    <Page>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Stat label="Overdue" value={L("overdue").length} tone={L("overdue").length ? "danger" : undefined} to="/my-tasks"
          icon={<AlertTriangle size={ICON} />} hint={L("overdue").length ? "Past deadline" : "Nothing overdue"} />
        <Stat label="Due today" value={L("today").length} tone={L("today").length ? "warn" : undefined} to="/my-tasks"
          icon={<CalendarClock size={ICON} />} hint={L("upcoming").length ? `${L("upcoming").length} more due soon` : "Nothing else due soon"} />
        <Stat label="Needs revision" value={L("revision").length} tone={L("revision").length ? "danger" : undefined} to="/my-tasks"
          icon={<RotateCcw size={ICON} />} hint="Returned by reviewer" />
        <Stat label="Waiting review" value={L("submitted").length} to="/my-tasks" icon={<Clock size={ICON} />} hint="Submitted by you" />
        <Stat label="Messages" value={d.unread_messages ?? 0} to="/messenger" icon={<MessageSquare size={ICON} />} hint="Unread in Messenger" />
        <Stat label="Hours this week" value={d.timesheet_week?.hours ?? 0} to="/timesheets" icon={<Timer size={ICON} />} hint={weekOf} />
      </div>

      {clear.length > 0 && (
        <div className="flex items-start gap-2 border border-line rounded-sm bg-surface px-4 py-3 text-[14px]" role="status">
          <CheckCircle2 size={16} className="text-ok shrink-0 mt-0.5" aria-hidden />
          <span><strong className="font-semibold">{allClear ? "All clear:" : "Also clear:"}</strong> {clear.join(", ")}.</span>
        </div>
      )}

      <div className="grid xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        <div className="space-y-6 min-w-0">
          {todayRows.length > 0 && <Panel title="Today" subtitle="Overdue and due today" pad={false}><TaskTable rows={todayRows} {...taskProps} /></Panel>}
          {L("revision").length > 0 && <Panel title="Needs revision" pad={false}><TaskTable rows={L("revision")} {...taskProps} /></Panel>}
          {L("to_review").length > 0 && <Panel title="To review" subtitle="You are the reviewer" pad={false}><TaskTable rows={L("to_review")} {...taskProps} /></Panel>}
          {soon.length > 0 && <Panel title="Due soon" pad={false} actions={soon.length > 10 ? <Link to="/my-tasks" className="t-small underline">All {soon.length} tasks</Link> : undefined}>
            <TaskTable rows={soon.slice(0, 10)} {...taskProps} /></Panel>}
          {L("submitted").length > 0 && <Panel title="Waiting review" subtitle="Submitted by you" pad={false}><TaskTable rows={L("submitted")} {...taskProps} /></Panel>}
          {!anyTasks && (
            <Empty icon={<CheckCircle2 size={20} />} action={<Link to="/my-tasks" className="t-small underline">Open my tasks</Link>}>
              No open tasks assigned to you right now.
            </Empty>
          )}
          {projects.length > 0 && (
            <Panel title="My projects" pad={false}>
              <div className="overflow-x-auto">
                <table className="ds">
                  <thead><tr><th>Project</th><th>Phase</th><th className="w-[180px]">Progress</th><th>Status</th></tr></thead>
                  <tbody>
                    {projects.map((p) => (
                      <tr key={p.id}>
                        <td><Link to={`/projects/${p.id}`} className="hover:underline font-medium">{p.name}</Link>
                          <span className="block font-mono text-[12px] text-muted">{p.code}</span></td>
                        <td className="t-small">{p.phase || "—"}</td>
                        <td><Progress value={p.progress ?? 0} showValue tone="auto" label={`${p.code} progress`} /></td>
                        <td><Status value={p.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}
        </div>
        <div className="space-y-6 min-w-0">
          <Panel title="Attendance today"><CheckIn att={d.attendance} /></Panel>
          {transfers.length > 0 && (
            <Panel title="Incoming transfers" actions={<Link to={ackNeeded ? "/transfers?box=pending" : "/transfers"} className="t-small underline">
              {ackNeeded ? `${ackNeeded} to acknowledge` : "Inbox"}</Link>}>
              <ul className="space-y-3">
                {transfers.map((x) => (
                  <li key={x.id} className="t-small">
                    <div className="flex justify-between gap-2 items-start">
                      <Link to={`/transfers/${x.id}`} className="hover:underline font-medium text-[13.5px] truncate">{x.subject || "(no subject)"}</Link>
                      {x.ack_required && !x.acknowledged ? <Badge tone="warn">Ack needed</Badge> : x.acknowledged ? <Badge tone="ok">Acknowledged</Badge> : null}
                    </div>
                    <div className="text-muted truncate">{x.from} · {sentence(x.purpose)} · {fmtDateTime(x.sent_at)}</div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {meetings.length > 0 && (
            <Panel title="Upcoming meetings" actions={<Link to="/calendar" className="t-small underline">Calendar</Link>}>
              <ul className="space-y-3">
                {meetings.map((m) => (
                  <li key={m.id} className="t-small">
                    <Link to={`/calendar?meeting=${m.id}`} className="hover:underline font-medium text-[13.5px] block truncate">{m.title}</Link>
                    <span className="text-muted num">{fmtDateTime(m.starts_at)}{m.kind && m.kind !== "internal" ? ` · ${sentence(m.kind)}` : ""}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Announcements />
          {(d.leave_balance ?? []).length > 0 && (
            <Panel title={`Leave balance ${new Date().getFullYear()}`} pad={false} actions={<Link to="/leave?new=1" className="t-small underline">Request leave</Link>}>
              <table className="ds">
                <thead><tr><th>Type</th><th className="text-right">Used</th><th className="text-right">Pending</th><th className="text-right">Left</th></tr></thead>
                <tbody>
                  {(d.leave_balance ?? []).map((b: any) => (
                    <tr key={b.policy_id}><td>{b.category}</td><td className="text-right num">{b.used}</td><td className="text-right num">{b.pending}</td>
                      <td className="text-right num font-medium">{b.remaining ?? (b.entitlement ? b.entitlement - b.used : "—")}</td></tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
          {files.length > 0 && (
            <Panel title="Files shared with me via tasks">
              <ul className="space-y-2 t-small">
                {files.map((f) => (
                  <li key={f.id} className="flex justify-between gap-2"><Link to={`/files?file=${f.id}`} className="hover:underline truncate">{f.name}</Link>
                    {f.revision && <span className="text-muted shrink-0">{f.revision}</span>}</li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </Page>
  );
}

/** Latest office announcements; hidden entirely when there are none. */
function Announcements() {
  const { data: channels = [] } = useQuery({ queryKey: ["chat-channels"], queryFn: () => get<any[]>("/chat/channels") });
  const ch = channels.find((c) => c.kind === "announcement");
  const { data } = useQuery({ queryKey: ["dashboard", "announcements", ch?.id], queryFn: () => get<any>(`/chat/channels/${ch!.id}/messages?limit=5`), enabled: !!ch });
  const msgs = [...(data?.messages ?? [])].reverse().filter((m: any) => !m.deleted);
  if (!msgs.length) return null;
  return (
    <Panel title="Announcements" actions={ch && <Link to={`/messenger?channel=${ch.id}`} className="t-small underline">Open channel</Link>}>
      <ul className="space-y-3">
        {msgs.map((m: any) => (
          <li key={m.id} className="text-[13.5px]">
            <p className="whitespace-pre-wrap">{m.body}</p>
            <div className="t-small text-muted">{m.user?.name} · {fmtDateTime(m.created_at)}</div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
