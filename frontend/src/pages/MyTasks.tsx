import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, CalendarClock, CalendarDays, CheckCircle2, ClipboardCheck, Clock, Columns3, Inbox, List, OctagonAlert, Play, Plus,
  RotateCcw, Send,
} from "lucide-react";
import { get, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useLiveEvent } from "../hooks/useLive";
import {
  Avatar, Badge, Button, Empty, ErrorBox, Field, Input, Page, PageHeader, Panel, Priority, Progress, Segmented, Select, Spinner, Status,
  Tabs, cx, fmtDate, todayISO,
} from "../components/ui";
import { TaskFormModal, useQuickTaskActions, useMetaLists } from "./project/shared";
import { ProjectSearchSelect, UserSearchSelect } from "./admin/shared";

/** Workflow order used for sorting and for the board columns. */
const STATUS_RANK: Record<string, number> = {
  blocked: 0, revision_required: 1, todo: 2, in_progress: 3, submitted: 4, approved: 5, completed: 6, cancelled: 7,
};
const STATUS_LABEL: Record<string, string> = {
  todo: "To do", in_progress: "In progress", blocked: "Blocked", submitted: "Submitted for review",
  revision_required: "Revision required", approved: "Approved", completed: "Completed", cancelled: "Cancelled",
};
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

type Tone = "danger" | "warn" | "ok" | undefined;
const GROUPS: { key: string; label: string; empty: string; icon: ReactNode; tone?: Tone; hint?: string; hideEmpty?: boolean }[] = [
  { key: "overdue", label: "Overdue", empty: "Nothing overdue.", icon: <AlertTriangle size={16} />, tone: "danger", hint: "Past the deadline and not yet submitted" },
  { key: "revision", label: "Revision required", empty: "No revisions requested.", icon: <RotateCcw size={16} />, tone: "danger", hint: "Returned by the reviewer — see the review comments" },
  { key: "today", label: "Due today / in progress", empty: "Nothing due today.", icon: <CalendarClock size={16} /> },
  { key: "upcoming", label: "Upcoming", empty: "No upcoming deadlines.", icon: <CalendarDays size={16} /> },
  { key: "no_deadline", label: "No deadline", empty: "—", icon: <Clock size={16} />, hideEmpty: true },
  { key: "submitted", label: "Submitted for review", empty: "Nothing waiting for review.", icon: <Send size={16} />, tone: "warn", hint: "Waiting for the reviewer's decision" },
  { key: "to_review", label: "To review", empty: "Nothing to review.", icon: <ClipboardCheck size={16} />, tone: "warn", hint: "Work submitted by others where you are the reviewer", hideEmpty: true },
  { key: "completed", label: "Approved and completed", empty: "No completed tasks yet.", icon: <CheckCircle2 size={16} />, tone: "ok", hint: "Most recent 50" },
];

/** Board columns. Approved/completed is read-only: cards only reach it through the reviewer's decision. */
const COLUMNS: { key: string; label: string; statuses: string[]; tone?: Tone; icon: ReactNode }[] = [
  { key: "todo", label: "To do", statuses: ["todo"], icon: <Clock size={14} /> },
  { key: "in_progress", label: "In progress", statuses: ["in_progress"], icon: <Play size={14} /> },
  { key: "blocked", label: "Blocked", statuses: ["blocked"], tone: "danger", icon: <OctagonAlert size={14} /> },
  { key: "submitted", label: "Submitted for review", statuses: ["submitted"], tone: "warn", icon: <Send size={14} /> },
  { key: "revision_required", label: "Revision required", statuses: ["revision_required"], tone: "danger", icon: <RotateCcw size={14} /> },
  { key: "done", label: "Approved / completed", statuses: ["approved", "completed"], tone: "ok", icon: <CheckCircle2 size={14} /> },
];

type Filters = { project_id: number | null; status: string; priority: string; q: string; assignee_id: number | null };
const NO_FILTERS: Filters = { project_id: null, status: "", priority: "", q: "", assignee_id: null };

const sortTasks = (rows: any[]) => [...rows].sort((a, b) =>
  (Number(!!b.overdue) - Number(!!a.overdue))
  || ((a.deadline ?? "9999") < (b.deadline ?? "9999") ? -1 : (a.deadline ?? "9999") > (b.deadline ?? "9999") ? 1 : 0)
  || ((PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2))
  || ((STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9)));

/** Whole days between the deadline and today (office time). */
const daysLate = (deadline?: string | null) =>
  deadline ? Math.round((new Date(todayISO() + "T00:00:00").getTime() - new Date(deadline + "T00:00:00").getTime()) / 86400000) : 0;

export default function MyTasks() {
  const { me, has } = useAuth();
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const canSeeAll = has("tasks.manage_all") || has("projects.view_all") || has("reports.view");
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [view, setView] = useState<"list" | "kanban">("list");
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const { taskStatuses } = useMetaLists();
  const actions = useQuickTaskActions();
  useLiveEvent("notification", () => qc.invalidateQueries({ queryKey: ["tasks"] }));

  const my = useQuery({ queryKey: ["tasks", "my"], queryFn: () => get<Record<string, any[]>>("/tasks/my"), enabled: scope === "mine" });
  const done = useQuery({
    queryKey: ["tasks", "my-completed"], queryFn: () => get<any[]>("/tasks?mine=true&status=approved,completed"), enabled: scope === "mine",
  });
  const all = useQuery({
    queryKey: ["tasks", "all", f.project_id, f.status, f.assignee_id, f.q],
    queryFn: () => get<any[]>(`/tasks${qs({ project_id: f.project_id, status: f.status, assignee_id: f.assignee_id, q: f.q })}`),
    enabled: scope === "all",
  });

  const match = (t: any) => (!f.project_id || t.project_id === f.project_id) && (!f.status || t.status === f.status)
    && (!f.priority || t.priority === f.priority) && (!f.q || t.title.toLowerCase().includes(f.q.toLowerCase()));

  const groups = useMemo(() => {
    const g: Record<string, any[]> = {};
    if (my.data) for (const k of Object.keys(my.data)) g[k] = sortTasks(my.data[k].filter(match));
    g.completed = (done.data ?? []).filter(match).slice(0, 50);
    return g;
  }, [my.data, done.data, f]); // eslint-disable-line react-hooks/exhaustive-deps

  const flat: any[] = useMemo(() => {
    if (scope === "all") return (all.data ?? []).filter((t) => !f.priority || t.priority === f.priority);
    const seen = new Set<number>();
    return Object.values(groups).flat().filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
  }, [scope, all.data, groups, f.priority]);

  const closeNew = () => { sp.delete("new"); setSp(sp, { replace: true }); };
  const loading = scope === "mine" ? my.isLoading : all.isLoading;
  const error = scope === "mine" ? my.error : all.error;
  const filtered = JSON.stringify(f) !== JSON.stringify(NO_FILTERS);
  const statusOpts = (taskStatuses.length ? taskStatuses : Object.keys(STATUS_LABEL))
    .slice().sort((a, b) => (STATUS_RANK[a] ?? 9) - (STATUS_RANK[b] ?? 9))
    .map((s) => ({ value: s, label: STATUS_LABEL[s] ?? s }));
  // Tasks the API lists as "to review" for this user (the only cards that get a Review shortcut).
  const reviewIds = useMemo(() => new Set<number>((scope === "mine" ? my.data?.to_review ?? [] : []).map((t: any) => t.id)), [scope, my.data]);
  const rowActions = { meId: me?.user.id, actions, reviewIds };

  return (
    <>
      <PageHeader title={scope === "mine" ? "My tasks" : "All tasks"} subtitle="Assignments, reviews and deadlines"
        actions={<>
          <Segmented ariaLabel="View" value={view} onChange={setView} options={[
            { key: "list", label: "List", icon: <List size={14} aria-hidden /> },
            { key: "kanban", label: "Board", icon: <Columns3 size={14} aria-hidden /> },
          ]} />
          <Button variant="primary" icon={<Plus size={15} />} onClick={() => setSp({ new: "1" })}>New task</Button>
        </>} />
      {canSeeAll && (
        <div className="px-6 bg-bg">
          <Tabs tabs={[{ key: "mine", label: "My tasks" }, { key: "all", label: "All tasks" }]} value={scope} onChange={setScope} />
        </div>
      )}
      <Page>
        <section aria-label="Filters" className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 items-end">
          <Field label="Project"><ProjectSearchSelect value={f.project_id} onChange={(v) => setF({ ...f, project_id: v })} placeholder="All projects" /></Field>
          <Field label="Status">
            <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={statusOpts} placeholder="Any status" /></Field>
          <Field label="Priority">
            <Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}
              options={[{ value: "urgent", label: "Urgent" }, { value: "high", label: "High" }, { value: "normal", label: "Normal" }, { value: "low", label: "Low" }]} placeholder="Any priority" /></Field>
          {scope === "all" && (
            <Field label="Assignee"><UserSearchSelect value={f.assignee_id} onChange={(v) => setF({ ...f, assignee_id: v })} placeholder="Anyone" /></Field>
          )}
          <Field label="Search"><Input type="search" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Task title…" /></Field>
          {filtered && <div><Button variant="ghost" onClick={() => setF(NO_FILTERS)}>Clear filters</Button></div>}
        </section>
        <ErrorBox error={error} />
        {loading && <Spinner />}

        {!loading && scope === "mine" && view === "list" && <Summary groups={groups} />}

        {!loading && view === "kanban" && <Board rows={flat} {...rowActions} />}

        {!loading && view === "list" && scope === "mine" && GROUPS.map((g) => {
          const rows = groups[g.key] ?? [];
          if (!rows.length && g.hideEmpty) return null;
          if (!rows.length) {
            // Empty groups collapse to a single line so the groups with work stay in view.
            return (
              <section key={g.key} id={`group-${g.key}`} aria-labelledby={`h-${g.key}`} className="scroll-mt-4 border border-line rounded-sm px-4 h-12 flex items-center gap-2 text-[14px]">
                <span aria-hidden className="text-muted">{g.icon}</span>
                <h2 id={`h-${g.key}`} className="font-semibold">{g.label}</h2>
                <span className="text-[12px] num px-1.5 rounded-full bg-surface-2 text-muted font-medium">0<span className="sr-only"> tasks</span></span>
                <span className="text-muted text-[13px] ml-2 truncate">{g.empty}</span>
              </section>
            );
          }
          return (
            <section key={g.key} id={`group-${g.key}`} aria-labelledby={`h-${g.key}`} className="scroll-mt-4">
              <Panel pad={false} subtitle={g.hint}
                title={<span id={`h-${g.key}`} className="inline-flex items-center gap-2">
                  <span aria-hidden className={cx(g.tone === "danger" && rows.length ? "text-danger" : g.tone === "warn" && rows.length ? "text-warn" : g.tone === "ok" ? "text-ok" : "text-muted")}>{g.icon}</span>
                  {g.label}
                  <span className={cx("text-[12px] num px-1.5 rounded-full font-medium",
                    g.tone === "danger" && rows.length ? "bg-danger-bg text-danger" : "bg-surface-2 text-muted")}>{rows.length}<span className="sr-only"> tasks</span></span>
                </span>}>
                {rows.length ? <TaskList rows={rows} {...rowActions} review={g.key === "to_review"} />
                  : <p className="px-4 py-3 text-[13px] text-muted">{g.empty}</p>}
              </Panel>
            </section>
          );
        })}
        {!loading && view === "list" && scope === "all" && (
          flat.length ? <Panel pad={false} title="Tasks" subtitle={<span className="num">{flat.length} shown</span>}><TaskList rows={sortTasks(flat)} {...rowActions} showProject /></Panel>
            : <Empty icon={<Inbox size={22} />}>No tasks match these filters.</Empty>
        )}
      </Page>
      <TaskFormModal open={sp.get("new") === "1"} onClose={closeNew} projectId={f.project_id ?? undefined} />
    </>
  );
}

/** Jump links with counts for the "My tasks" groups. */
function Summary({ groups }: { groups: Record<string, any[]> }) {
  const items = GROUPS.filter((g) => !g.hideEmpty || (groups[g.key] ?? []).length);
  return (
    <nav aria-label="Task groups" className="flex flex-wrap gap-2">
      {items.map((g) => {
        const n = (groups[g.key] ?? []).length;
        const hot = n > 0 && (g.tone === "danger" || g.tone === "warn");
        return (
          <a key={g.key} href={`#group-${g.key}`}
            className={cx("inline-flex items-center gap-1.5 h-9 px-3 border rounded-sm text-[13px] hover:bg-surface",
              hot && g.tone === "danger" ? "border-danger/40 bg-danger-bg text-danger hover:bg-danger-bg" :
              hot && g.tone === "warn" ? "border-warn/40 bg-warn-bg text-warn hover:bg-warn-bg" : "border-line-strong")}>
            <span aria-hidden>{g.icon}</span>{g.label}<span className="num font-semibold">{n}</span>
          </a>
        );
      })}
    </nav>
  );
}

type RowActs = { meId?: number; actions: ReturnType<typeof useQuickTaskActions>; reviewIds?: Set<number> };

/**
 * Assignee shortcuts that mirror the API workflow (backend/app/api/tasks.py):
 * start (to do / blocked / revision required → in progress) and submit (in progress → submitted for review).
 * Approval is never offered here — reviewers decide on the task page.
 */
function QuickActions({ t, meId, actions, review, compact }: Omit<RowActs, "reviewIds"> & { t: any; review?: boolean; compact?: boolean }) {
  const mine = !!meId && (t.assignees ?? []).some((a: any) => a.id === meId);
  const startBusy = actions.start.isPending && actions.start.variables?.id === t.id;
  const submitBusy = actions.submit.isPending && actions.submit.variables?.id === t.id;
  if (review && t.status === "submitted") {
    return <Link to={`/tasks/${t.id}`} aria-label={`Review ${t.title}`}
      className={cx("inline-flex items-center justify-center gap-1.5 h-8 px-2.5 text-[13px] font-medium border rounded-sm bg-primary text-on-primary border-primary hover:opacity-90", compact && "w-full")}>
      <ClipboardCheck size={13} aria-hidden />Review</Link>;
  }
  if (!mine) return null;
  if (["todo", "blocked", "revision_required"].includes(t.status)) {
    return <Button size="sm" icon={<Play size={13} />} loading={startBusy} disabled={actions.busy} onClick={() => actions.start.mutate(t)} className={compact ? "w-full" : undefined}
      aria-label={`Start work on ${t.title}`}>{t.status === "revision_required" && !compact ? "Start revision" : "Start"}</Button>;
  }
  if (t.status === "in_progress") {
    return <Button size="sm" icon={<Send size={13} />} loading={submitBusy} disabled={actions.busy} onClick={() => actions.submit.mutate(t)} className={compact ? "w-full" : undefined}
      aria-label={`Submit ${t.title} for review`}>{compact ? "Submit" : "Submit for review"}</Button>;
  }
  return null;
}

function Deadline({ t }: { t: any }) {
  if (!t.deadline) return <span className="text-muted">No deadline</span>;
  if (t.overdue) {
    const n = daysLate(t.deadline);
    return (
      <span className="inline-flex flex-col leading-tight">
        <span className="num text-danger font-medium">{fmtDate(t.deadline)}</span>
        <span className="inline-flex items-center gap-1 text-[12px] text-danger"><AlertTriangle size={12} aria-hidden />Overdue{n > 0 ? ` by ${n} day${n === 1 ? "" : "s"}` : ""}</span>
      </span>
    );
  }
  return <span className="num">{fmtDate(t.deadline)}</span>;
}

function People({ users, max = 3 }: { users?: { id: number; name: string }[]; max?: number }) {
  if (!users?.length) return <span className="text-muted">Unassigned</span>;
  const shown = users.slice(0, max);
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="flex -space-x-1.5 shrink-0" aria-hidden>{shown.map((u) => <Avatar key={u.id} name={u.name} size={22} />)}</span>
      <span className="truncate text-[13px]">{users.map((u) => u.name).join(", ")}</span>
    </span>
  );
}

function TaskList({ rows, showProject = true, review, ...acts }: RowActs & { rows: any[]; showProject?: boolean; review?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="ds">
        <thead>
          <tr>
            <th>Task</th>
            {showProject && <th>Project</th>}
            <th>Assignees</th>
            <th>Deadline</th>
            <th>Status</th>
            <th className="w-36">Progress</th>
            <th className="text-right w-44">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td className="min-w-[220px]">
                <Link to={`/tasks/${t.id}`} className="font-medium hover:underline">{t.title}</Link>
                {(t.priority && t.priority !== "normal") && <span className="ml-2 align-middle"><Priority value={t.priority} /></span>}
              </td>
              {showProject && <td className="whitespace-nowrap">{t.project ? <Link to={`/projects/${t.project.id}`} className="hover:underline num" title={t.project.name}>{t.project.code}</Link> : "—"}</td>}
              <td className="max-w-[220px]"><People users={t.assignees} /></td>
              <td className="whitespace-nowrap"><Deadline t={t} /></td>
              <td><Status value={t.status} /></td>
              <td><Progress value={t.progress ?? 0} showValue tone="auto" overdue={t.overdue} label={`Progress of ${t.title}`} /></td>
              <td className="text-right whitespace-nowrap"><QuickActions t={t} review={review} meId={acts.meId} actions={acts.actions} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Board({ rows, ...acts }: RowActs & { rows: any[] }) {
  return (
    <section aria-label="Task board" className="space-y-3">
      <p className="text-[12.5px] text-muted flex items-center gap-1.5">
        <ClipboardCheck size={14} aria-hidden />
        Use the buttons on each card to start or submit your work. Tasks move to approved only after the reviewer's decision.
      </p>
      <div className="overflow-x-auto pb-2">
        <div className="grid gap-3 min-w-[1020px]" style={{ gridTemplateColumns: `repeat(${COLUMNS.length}, minmax(170px, 1fr))` }}>
          {COLUMNS.map((c) => {
            const col = rows.filter((t) => c.statuses.includes(t.status));
            const sorted = c.key === "done" ? col : sortTasks(col);
            return (
              <section key={c.key} className="border border-line bg-surface rounded-sm min-h-[240px] flex flex-col min-w-0" aria-labelledby={`col-${c.key}`}>
                <header className={cx("min-h-[52px] py-2 px-3 flex items-center justify-between gap-2 border-b border-line bg-bg rounded-t-sm",
                  c.tone === "danger" && col.length > 0 && "border-t-2 border-t-danger",
                  c.tone === "warn" && col.length > 0 && "border-t-2 border-t-warn",
                  c.tone === "ok" && col.length > 0 && "border-t-2 border-t-ok")}>
                  <h3 id={`col-${c.key}`} className="text-[13.5px] font-semibold flex items-start gap-1.5 min-w-0 leading-tight pt-0.5">
                    <span aria-hidden className={cx("shrink-0 -mt-px", c.tone === "danger" ? "text-danger" : c.tone === "warn" ? "text-warn" : c.tone === "ok" ? "text-ok" : "text-muted")}>{c.icon}</span>
                    <span>{c.label}</span>
                  </h3>
                  <span className="text-[12px] num px-1.5 rounded-full bg-surface-2 text-muted font-medium shrink-0">{col.length}<span className="sr-only"> tasks</span></span>
                </header>
                <ul className="p-2 space-y-2 flex-1">
                  {sorted.map((t) => <li key={t.id}><Card t={t} {...acts} /></li>)}
                  {col.length === 0 && <li className="text-[12.5px] text-muted text-center py-6">No tasks</li>}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Card({ t, ...acts }: RowActs & { t: any }) {
  const mine = !!acts.meId && (t.assignees ?? []).some((a: any) => a.id === acts.meId);
  const reviewing = !mine && t.status === "submitted" && !!acts.reviewIds?.has(t.id);
  return (
    <article className={cx("border bg-bg rounded-sm p-3 space-y-2 hover:border-line-strong",
      t.overdue || t.status === "blocked" ? "border-danger/50" : "border-line")}>
      <div className="flex flex-wrap items-center justify-between gap-1 text-[12px] text-muted">
        <span className="num" title={t.project?.name}>{t.project?.code ?? "—"}</span>
        <Priority value={t.priority} />
      </div>
      <Link to={`/tasks/${t.id}`} className="block text-[13.5px] font-medium leading-snug hover:underline">{t.title}</Link>
      {(t.overdue || t.status === "revision_required") && (
        <div className="flex flex-wrap gap-1">
          {t.overdue && <Badge tone="danger">Overdue{daysLate(t.deadline) > 0 ? ` ${daysLate(t.deadline)}d` : ""}</Badge>}
          {t.status === "revision_required" && <Badge tone="danger" icon={<RotateCcw size={12} aria-hidden />}>Revision</Badge>}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 text-[12.5px]">
        <span className={cx("inline-flex items-center gap-1 num whitespace-nowrap", t.overdue ? "text-danger font-medium" : "text-muted")}>
          <CalendarDays size={12} aria-hidden /><span className="sr-only">Deadline </span>{t.deadline ? fmtDate(t.deadline) : "No deadline"}
        </span>
        <span className="flex -space-x-1.5" title={(t.assignees ?? []).map((a: any) => a.name).join(", ")}>
          {(t.assignees ?? []).slice(0, 3).map((a: any) => <Avatar key={a.id} name={a.name} size={22} />)}
          <span className="sr-only">Assigned to {(t.assignees ?? []).map((a: any) => a.name).join(", ") || "nobody"}</span>
        </span>
      </div>
      {!["approved", "completed"].includes(t.status) && <Progress value={t.progress ?? 0} showValue tone="auto" overdue={t.overdue} label={`Progress of ${t.title}`} />}
      {(mine || reviewing) && <div className="pt-0.5"><QuickActions t={t} review={reviewing} meId={acts.meId} actions={acts.actions} compact /></div>}
    </article>
  );
}
