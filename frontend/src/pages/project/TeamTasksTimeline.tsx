import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { del, post } from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { Avatar, Badge, Button, Checkbox, Field, Input, Panel, Select, Spinner, cx, fmtDate, titleCase, todayISO } from "../../components/ui";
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
    <div className="space-y-5">
      <Panel title={`Team (${members.length})`} pad={false}>
        <table className="ds">
          <thead><tr><th>Person</th><th>Project role</th><th>Responsibility</th><th>Can approve</th><th>Added</th>{p.can_manage && <th />}</tr></thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td><span className="inline-flex items-center gap-2"><Avatar name={m.user?.name} />
                  <span><span className="font-medium">{m.user?.name}</span><span className="block text-[11px] text-muted">{m.user?.designation}</span></span></span></td>
                <td>
                  {p.can_manage && (m.project_role !== "manager" || has("projects.manage_all")) ? (
                    <Select aria-label={`Role of ${m.user?.name}`} className="!h-7 !w-32" value={m.project_role} options={roles.includes(m.project_role) ? roles : [m.project_role, ...roles]}
                      onChange={(e) => add.mutate({ user_id: m.user_id, project_role: e.target.value, responsibility: m.responsibility, can_approve: m.can_approve })} />
                  ) : <Badge tone={m.project_role === "manager" ? "solid" : "muted"}>{m.project_role}</Badge>}
                </td>
                <td className="text-[12.5px]">{m.responsibility || "—"}</td>
                <td>
                  {p.can_manage ? <Checkbox label={m.can_approve ? "Yes" : "No"} checked={!!m.can_approve}
                    onChange={(v) => add.mutate({ user_id: m.user_id, project_role: m.project_role, responsibility: m.responsibility, can_approve: v })} />
                    : m.can_approve ? "Yes" : "No"}
                </td>
                <td className="text-muted text-[12px]">{fmtDate(m.added_at)}</td>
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
        {!members.length && <div className="p-3 text-muted text-[12px]">No team members yet.</div>}
      </Panel>
      {p.can_manage && (
        <Panel title="Add team member">
          <div className="grid md:grid-cols-[1fr_160px_1fr_auto_auto] gap-2 items-end">
            <Field label="Person"><UserSelect value={f.user_id} onChange={(v) => setF({ ...f, user_id: v })} exclude={members.map((m) => m.user_id)} /></Field>
            <Field label="Project role"><Select value={f.project_role} onChange={(e) => setF({ ...f, project_role: e.target.value })} options={roles} /></Field>
            <Field label="Responsibility"><Input value={f.responsibility} onChange={(e) => setF({ ...f, responsibility: e.target.value })} /></Field>
            <div className="h-8 flex items-center"><Checkbox label="Can approve" checked={f.can_approve} onChange={(v) => setF({ ...f, can_approve: v })} /></div>
            <Button variant="primary" disabled={!f.user_id || add.isPending} onClick={() => add.mutate(f)}>Add</Button>
          </div>
        </Panel>
      )}
      {(p.folders ?? []).length > 0 && (
        <Panel title="Mapped folders">
          <ul className="text-[12.5px] space-y-1">{p.folders.map((fo: any) => <li key={fo.mapping_id}><span className="text-muted">{fo.root_name}/</span>{fo.rel_path}</li>)}</ul>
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
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-end justify-between">
        <div className="flex gap-2 items-end">
          <Field label="Status" className="w-44">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}
              options={[{ value: "open", label: "Open tasks" }, { value: "", label: "All tasks" }, ...taskStatuses.map((s) => ({ value: s, label: titleCase(s) }))]} />
          </Field>
          <Field label="Assignee" className="w-52"><UserSelect value={assignee} onChange={setAssignee} placeholder="Anyone" /></Field>
        </div>
        {p.can_assign && <Button variant="primary" icon={<Plus size={14} />} onClick={() => setOpen(true)}>New task</Button>}
      </div>
      {isLoading ? <Spinner /> : (
        <TaskTable rows={rows} compact meId={me?.user.id} busy={actions.busy} onStart={(t) => actions.start.mutate(t)}
          onSubmit={(t) => actions.submit.mutate(t)} empty="No tasks match." />
      )}
      <TaskFormModal open={open} onClose={() => setOpen(false)} projectId={pid} />
    </div>
  );
}

// ---------------------------------------------------------------- timeline (simple Gantt)
type Bar = { key: string; label: string; start: string; end: string; kind: "phase" | "task" | "milestone"; status?: string; link?: string; overdue?: boolean };

export function TimelineTab({ p, pid }: TabProps) {
  const { data: tasks = [], isLoading } = useProjectTasks(pid);
  const [showDone, setShowDone] = useState(false);
  const today = todayISO();
  const { bars, start, end } = useMemo(() => {
    const out: Bar[] = [];
    (p.phases ?? []).forEach((ph: any) => {
      if (ph.start_date || ph.end_date) {
        out.push({ key: `ph${ph.id}`, label: ph.name, start: ph.start_date ?? ph.end_date, end: ph.end_date ?? ph.start_date, kind: "phase", status: ph.status });
      }
    });
    (p.milestones ?? []).forEach((m: any) => m.due_date && out.push({ key: `m${m.id}`, label: m.title, start: m.due_date, end: m.due_date, kind: "milestone", status: m.done ? "completed" : "open" }));
    tasks.filter((t) => (showDone || !["approved", "completed", "cancelled"].includes(t.status)) && (t.deadline || t.start_date)).forEach((t) => {
      const s = t.start_date ?? t.deadline;
      const e = t.deadline ?? t.start_date;
      out.push({ key: `t${t.id}`, label: t.title, start: s <= e ? s : e, end: s <= e ? e : s, kind: "task", status: t.status, link: `/tasks/${t.id}`, overdue: t.overdue });
    });
    const dates = out.flatMap((b) => [b.start, b.end]).concat([p.start_date, p.target_date, today].filter(Boolean));
    let s = dates.reduce((a, b) => (b < a ? b : a), today);
    let e = dates.reduce((a, b) => (b > a ? b : a), today);
    s = addDays(s, -3);
    e = addDays(e, 3);
    if (daysBetween(s, e) < 28) e = addDays(s, 28);
    return { bars: out, start: s, end: e };
  }, [p, tasks, showDone, today]);

  const total = daysBetween(start, end) + 1;
  const pos = (d: string) => (100 * daysBetween(start, d)) / total;
  const months: { label: string; left: number }[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (d === start || d.endsWith("-01")) months.push({ label: new Date(d + "T00:00:00").toLocaleDateString("en-GB", { month: "short", year: "2-digit" }), left: pos(d) });
  }
  const weeks: number[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) if (new Date(d + "T00:00:00").getDay() === 1) weeks.push(pos(d));
  const sections: [string, Bar[]][] = [["Phases", bars.filter((b) => b.kind === "phase")], ["Milestones", bars.filter((b) => b.kind === "milestone")], ["Tasks", bars.filter((b) => b.kind === "task")]];

  if (isLoading) return <Spinner />;
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <div className="text-[12px] text-muted">{fmtDate(start)} – {fmtDate(end)} · Project {fmtDate(p.start_date)} → {fmtDate(p.target_date)}</div>
        <Checkbox label="Show completed tasks" checked={showDone} onChange={setShowDone} />
      </div>
      <div className="border border-line overflow-x-auto">
        <div className="min-w-[860px]">
          <div className="grid grid-cols-[240px_1fr] border-b border-line bg-surface h-7">
            <div className="label-caps px-2 flex items-center border-r border-line">Item</div>
            <div className="relative">
              {months.map((m) => <span key={m.left} className="absolute top-0 h-full border-l border-line-strong pl-1 text-[10.5px] text-muted flex items-center" style={{ left: `${m.left}%` }}>{m.label}</span>)}
            </div>
          </div>
          {sections.map(([title, list]) => (
            <div key={title}>
              <div className="label-caps px-2 h-6 flex items-center border-b border-line bg-bg">{title} <span className="ml-1 num">{list.length}</span></div>
              {list.length === 0 && <div className="text-[11.5px] text-muted px-2 py-1.5 border-b border-line">{title === "Phases" ? "No phase dates set — add start/end dates to phases to plot them." : "None with dates."}</div>}
              {list.map((b) => (
                <div key={b.key} className="grid grid-cols-[240px_1fr] border-b border-line h-7 hover:bg-surface">
                  <div className="px-2 text-[12px] truncate flex items-center border-r border-line" title={b.label}>
                    {b.link ? <Link to={b.link} className="hover:underline truncate">{b.label}</Link> : b.label}
                  </div>
                  <div className="relative">
                    {weeks.map((w) => <span key={w} className="absolute top-0 bottom-0 border-l border-line/60" style={{ left: `${w}%` }} />)}
                    <span className="absolute top-0 bottom-0 border-l border-danger" style={{ left: `${pos(today)}%` }} title="Today" />
                    {b.kind === "milestone" ? (
                      <span className={cx("absolute top-1/2 w-2.5 h-2.5 rotate-45 -translate-y-1/2 -translate-x-1/2 border", b.status === "completed" ? "bg-primary border-primary" : "bg-bg border-ink")}
                        style={{ left: `${pos(b.start) + 50 / total}%` }} title={`${b.label} · ${fmtDate(b.start)}`} />
                    ) : (
                      <span title={`${b.label} · ${fmtDate(b.start)} – ${fmtDate(b.end)}${b.status ? " · " + titleCase(b.status) : ""}`}
                        className={cx("absolute top-1.5 bottom-1.5 border",
                          b.kind === "phase" ? "bg-surface-2 border-line-strong" : "border-ink",
                          b.kind === "task" && (["approved", "completed"].includes(b.status ?? "") ? "bg-ok/60 border-ok" : b.overdue ? "bg-danger/40 border-danger" : b.status === "in_progress" ? "bg-primary" : "bg-bg"))}
                        style={{ left: `${pos(b.start)}%`, width: `${Math.max(0.6, (100 * (daysBetween(b.start, b.end) + 1)) / total)}%` }} />
                    )}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="flex gap-4 text-[11px] text-muted flex-wrap">
        <span className="inline-flex items-center gap-1"><span className="w-4 h-2.5 border border-ink bg-primary inline-block" /> In progress</span>
        <span className="inline-flex items-center gap-1"><span className="w-4 h-2.5 border border-ink bg-bg inline-block" /> Not started / submitted</span>
        <span className="inline-flex items-center gap-1"><span className="w-4 h-2.5 border border-danger bg-danger/40 inline-block" /> Overdue</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 border border-ink rotate-45 inline-block" /> Milestone</span>
        <span className="inline-flex items-center gap-1"><span className="w-px h-3 bg-danger inline-block" /> Today</span>
      </div>
    </div>
  );
}
