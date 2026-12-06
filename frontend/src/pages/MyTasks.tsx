import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Columns3, List, Plus } from "lucide-react";
import { get, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useLiveEvent } from "../hooks/useLive";
import { Button, ErrorBox, Input, Page, PageHeader, Panel, Priority, Select, Spinner, Tabs, cx, fmtDate, titleCase } from "../components/ui";
import { ProjectSelect, UserSelect } from "../components/pickers";
import { TaskFormModal, TaskTable, People, useQuickTaskActions, useMetaLists } from "./project/shared";

const GROUPS: { key: string; label: string; empty: string }[] = [
  { key: "overdue", label: "Overdue", empty: "Nothing overdue." },
  { key: "today", label: "Today", empty: "Nothing due today." },
  { key: "revision", label: "Revision required", empty: "No revisions requested." },
  { key: "upcoming", label: "Upcoming", empty: "No upcoming deadlines." },
  { key: "no_deadline", label: "No deadline", empty: "—" },
  { key: "submitted", label: "Waiting review", empty: "Nothing waiting for review." },
  { key: "to_review", label: "To review (assigned to me as reviewer)", empty: "Nothing to review." },
  { key: "completed", label: "Completed", empty: "No completed tasks yet." },
];
const KANBAN = ["todo", "in_progress", "blocked", "submitted", "revision_required", "approved", "completed"];

type Filters = { project_id: number | null; status: string; priority: string; q: string; assignee_id: number | null };

export default function MyTasks() {
  const { me, has } = useAuth();
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const canSeeAll = has("tasks.manage_all") || has("projects.view_all") || has("reports.view");
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [view, setView] = useState<"list" | "kanban">("list");
  const [f, setF] = useState<Filters>({ project_id: null, status: "", priority: "", q: "", assignee_id: null });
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
    if (my.data) for (const k of Object.keys(my.data)) g[k] = my.data[k].filter(match);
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

  return (
    <>
      <PageHeader title={scope === "mine" ? "My tasks" : "All tasks"} subtitle="Assignments, reviews and deadlines"
        actions={<>
          <div className="flex border border-line-strong rounded-sm" role="group" aria-label="View">
            <Button variant={view === "list" ? "primary" : "ghost"} icon={<List size={14} />} onClick={() => setView("list")} className="border-0">List</Button>
            <Button variant={view === "kanban" ? "primary" : "ghost"} icon={<Columns3 size={14} />} onClick={() => setView("kanban")} className="border-0">Board</Button>
          </div>
          <Button variant="primary" icon={<Plus size={14} />} onClick={() => setSp({ new: "1" })}>New task</Button>
        </>} />
      {canSeeAll && (
        <div className="px-6 bg-bg">
          <Tabs tabs={[{ key: "mine", label: "My tasks" }, { key: "all", label: "All tasks" }]} value={scope} onChange={setScope} />
        </div>
      )}
      <Page>
        <div className="flex flex-wrap gap-2 items-end">
          <div className="w-56"><label className="label-caps block mb-1">Project</label><ProjectSelect value={f.project_id} onChange={(v) => setF({ ...f, project_id: v })} placeholder="All projects" /></div>
          <div className="w-40"><label className="label-caps block mb-1">Status</label>
            <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={taskStatuses} placeholder="Any status" aria-label="Status" /></div>
          <div className="w-32"><label className="label-caps block mb-1">Priority</label>
            <Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} options={["low", "normal", "high", "urgent"]} placeholder="Any" aria-label="Priority" /></div>
          {scope === "all" && (
            <div className="w-52"><label className="label-caps block mb-1">Assignee</label><UserSelect value={f.assignee_id} onChange={(v) => setF({ ...f, assignee_id: v })} placeholder="Anyone" /></div>
          )}
          <div className="w-56"><label className="label-caps block mb-1">Search</label><Input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Task title…" aria-label="Search tasks" /></div>
          {(f.project_id || f.status || f.priority || f.q || f.assignee_id) && (
            <Button variant="ghost" onClick={() => setF({ project_id: null, status: "", priority: "", q: "", assignee_id: null })}>Clear</Button>
          )}
        </div>
        <ErrorBox error={error} />
        {loading && <Spinner />}
        {!loading && view === "kanban" && <Kanban rows={flat} />}
        {!loading && view === "list" && scope === "mine" && GROUPS.map((g) => {
          const rows = groups[g.key] ?? [];
          if (!rows.length && ["no_deadline", "to_review"].includes(g.key)) return null;
          return (
            <Panel key={g.key} title={<span>{g.label} <span className="text-muted num">{rows.length}</span></span>} pad={false}>
              <div className="p-2">
                <TaskTable rows={rows} meId={me?.user.id} empty={g.empty} busy={actions.busy}
                  onStart={(t) => actions.start.mutate(t)} onSubmit={(t) => actions.submit.mutate(t)} />
              </div>
            </Panel>
          );
        })}
        {!loading && view === "list" && scope === "all" && (
          <TaskTable rows={flat} meId={me?.user.id} busy={actions.busy} onStart={(t) => actions.start.mutate(t)}
            onSubmit={(t) => actions.submit.mutate(t)} empty="No tasks match these filters." />
        )}
      </Page>
      <TaskFormModal open={sp.get("new") === "1"} onClose={closeNew} projectId={f.project_id ?? undefined} />
    </>
  );
}

function Kanban({ rows }: { rows: any[] }) {
  return (
    <div className="grid gap-2 overflow-x-auto" style={{ gridTemplateColumns: `repeat(${KANBAN.length}, minmax(190px, 1fr))` }}>
      {KANBAN.map((s) => {
        const col = rows.filter((t) => t.status === s);
        return (
          <section key={s} className="border border-line bg-surface min-h-[200px]" aria-label={titleCase(s)}>
            <header className="h-8 px-2 flex items-center justify-between border-b border-line bg-bg">
              <span className="label-caps !text-ink">{titleCase(s)}</span><span className="text-muted text-[11px] num">{col.length}</span>
            </header>
            <div className="p-1.5 space-y-1.5">
              {col.map((t) => (
                <Link key={t.id} to={`/tasks/${t.id}`} className="block border border-line bg-bg p-2 hover:border-line-strong">
                  <div className="text-[12.5px] font-medium leading-snug">{t.title}</div>
                  <div className="text-[11px] text-muted mt-1 flex items-center gap-1.5 flex-wrap">
                    <span>{t.project?.code}</span>
                    <span className={cx(t.overdue && "text-danger font-semibold")}>{fmtDate(t.deadline)}</span>
                    <Priority value={t.priority} />
                  </div>
                  <div className="text-[11px] mt-1"><People users={t.assignees} /></div>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
