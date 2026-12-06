/**
 * Helpers shared by the task, project-workspace and calendar pages (kept here so shared UI files stay untouched).
 */
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { del, errMsg, get, patch, post } from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import {
  Badge, Button, Checkbox, Field, Input, KV, Modal, Priority, Select, Status, Textarea, cx, fmtDate, fmtDateTime,
  titleCase, toast,
} from "../../components/ui";
import { FilePicker, MultiUserSelect, ProjectSelect, UserSelect, useMeta, type FileLite } from "../../components/pickers";

// ---------------------------------------------------------------- mutations
type ActOpts = { ok?: string | ((r: any) => string); invalidate?: unknown[][]; onDone?: (r: any) => void; onError?: (e: unknown) => void };

/** useMutation + toast + cache invalidation in one call. */
export function useAct<V = any>(fn: (v: V) => Promise<any>, opts: ActOpts = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      if (opts.ok) toast.ok(typeof opts.ok === "function" ? opts.ok(r) : opts.ok);
      (opts.invalidate ?? []).forEach((k) => qc.invalidateQueries({ queryKey: k }));
      opts.onDone?.(r);
    },
    onError: (e) => {
      toast.error(errMsg(e));
      opts.onError?.(e);
    },
  });
}

// ---------------------------------------------------------------- dates
/** "YYYY-MM-DDTHH:mm" from a datetime-local input → ISO string with timezone. */
export const localToISO = (v: string) => (v ? new Date(v).toISOString() : null);
/** ISO (UTC) → value for a datetime-local input in the browser's local zone. */
export const isoToLocal = (v?: string | null) => {
  if (!v) return "";
  const d = new Date(v);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** Office-local (Asia/Dhaka) calendar date for an ISO datetime. */
export const isoDay = (v: string) => new Date(v).toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
export const addDays = (iso: string, n: number) => {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};
export const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000);

// ---------------------------------------------------------------- small bits
export const Section = ({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between">
      <h3 className="label-caps">{title}</h3>
      {actions && <div className="flex gap-1">{actions}</div>}
    </div>
    {children}
  </div>
);

export function OriginBadge({ origin, source }: { origin?: string; source?: string }) {
  if (!origin || origin === "user") return null;
  const label = origin === "fictional_demo" ? "Demo data" : origin === "public_verified" ? "Public source" : titleCase(origin);
  const b = <Badge tone={origin === "fictional_demo" ? "warn" : "info"}>{label}</Badge>;
  if (source && /^https?:\/\//.test(source)) {
    const url = source.split(" ")[0];
    return <a href={url} target="_blank" rel="noreferrer noopener" title={source}>{b}</a>;
  }
  return <span title={source}>{b}</span>;
}

export const FileLink = ({ id, name }: { id: number; name: string }) => (
  <Link to={`/files?file=${id}`} className="underline decoration-line-strong underline-offset-2 hover:decoration-ink">{name}</Link>
);

export const People = ({ users }: { users?: { id: number; name: string }[] }) =>
  users && users.length ? <span>{users.map((u) => u.name).join(", ")}</span> : <span className="text-muted">Unassigned</span>;

// ---------------------------------------------------------------- task list
export function TaskTable({ rows, meId, compact, onStart, onSubmit, busy, empty }: {
  rows: any[]; meId?: number; compact?: boolean; onStart?: (t: any) => void; onSubmit?: (t: any) => void;
  busy?: boolean; empty?: ReactNode;
}) {
  if (!rows.length) return <div className="text-muted text-[12px] py-3">{empty ?? "No tasks."}</div>;
  return (
    <div className="overflow-x-auto border border-line">
      <table className="ds">
        <thead>
          <tr>
            <th>Task</th>
            {!compact && <th>Project</th>}
            <th>Assignees</th>
            <th>Due</th>
            <th>Status</th>
            <th className="w-28">Progress</th>
            {(onStart || onSubmit) && <th className="w-36">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const mine = !!meId && (t.assignees ?? []).some((a: any) => a.id === meId);
            return (
              <tr key={t.id}>
                <td>
                  <Link to={`/tasks/${t.id}`} className="font-medium hover:underline">{t.title}</Link>
                  <span className="ml-1.5"><Priority value={t.priority} /></span>
                </td>
                {!compact && <td className="text-muted whitespace-nowrap">{t.project ? <Link to={`/projects/${t.project.id}`} className="hover:underline">{t.project.code}</Link> : "—"}</td>}
                <td className="text-[12px]"><People users={t.assignees} /></td>
                <td className={cx("whitespace-nowrap num", t.overdue && "text-danger font-semibold")}>{fmtDate(t.deadline)}</td>
                <td><Status value={t.status} /></td>
                <td><div className="flex items-center gap-1.5"><div className="flex-1 h-1.5 bg-surface-2"><div className="h-full bg-primary" style={{ width: `${t.progress ?? 0}%` }} /></div><span className="text-[11px] text-muted num w-7 text-right">{t.progress ?? 0}%</span></div></td>
                {(onStart || onSubmit) && (
                  <td>
                    {mine && ["todo", "blocked", "revision_required"].includes(t.status) && onStart && (
                      <Button size="sm" disabled={busy} onClick={() => onStart(t)}>Start</Button>
                    )}
                    {mine && t.status === "in_progress" && onSubmit && (
                      <Button size="sm" disabled={busy} onClick={() => onSubmit(t)}>Submit</Button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Start / submit shortcuts used by task lists. Submit without a file goes straight to review. */
export function useQuickTaskActions() {
  const inv = [["tasks"], ["task"], ["dashboard"], ["project"]];
  const start = useAct((t: any) => post(`/tasks/${t.id}/start`), { ok: "Task started", invalidate: inv });
  const submit = useAct((t: any) => post(`/tasks/${t.id}/submit`, { comments: "" }), { ok: "Submitted for review", invalidate: inv });
  return { start, submit, busy: start.isPending || submit.isPending };
}

// ---------------------------------------------------------------- task create
export function TaskFormModal({ open, onClose, projectId, onCreated }: {
  open: boolean; onClose: () => void; projectId?: number; onCreated?: (id: number) => void;
}) {
  const { has } = useAuth();
  const blank = () => ({
    title: "", project_id: projectId ?? (null as number | null), assignee_ids: [] as number[], start_date: "", deadline: "",
    priority: "normal", description: "", estimated_hours: "", needs_reviewer: false, reviewer_id: null as number | null,
    files: [] as FileLite[],
  });
  const [f, setF] = useState(blank);
  useEffect(() => { if (open) setF(blank()); }, [open, projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const { data: project } = useQuery({
    queryKey: ["project", f.project_id], queryFn: () => get<any>(`/projects/${f.project_id}`), enabled: open && !!f.project_id,
  });
  const memberIds = new Set<number>((project?.members ?? []).map((m: any) => m.user_id));
  const restrict = !has("tasks.manage_all") && !!project;
  const create = useAct(
    () => post<{ id: number }>("/tasks", {
      project_id: f.project_id, title: f.title.trim(), description: f.description, priority: f.priority,
      start_date: f.start_date || null, deadline: f.deadline || null,
      estimated_hours: f.estimated_hours ? Number(f.estimated_hours) : null,
      assignee_ids: f.assignee_ids, file_ids: f.files.map((x) => x.id),
      ...(f.needs_reviewer && f.reviewer_id ? { reviewer_id: f.reviewer_id } : {}),
    }),
    { ok: "Task created", invalidate: [["tasks"], ["dashboard"], ["project"]], onDone: (r) => { onClose(); onCreated?.(r.id); } },
  );
  const canSave = f.title.trim() && f.project_id && !create.isPending;
  return (
    <Modal open={open} onClose={onClose} title="New task" wide footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!canSave} onClick={() => create.mutate(undefined)}>Create task</Button>
    </>}>
      <Field label="Title"><Input value={f.title} onChange={(e) => set("title", e.target.value)} autoFocus /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Project">
          {projectId ? <Input value={project ? `${project.code} · ${project.name}` : `#${projectId}`} disabled />
            : <ProjectSelect value={f.project_id} onChange={(v) => setF((x) => ({ ...x, project_id: v, assignee_ids: [], files: [] }))} includeClosed={false} />}
        </Field>
        <Field label="Priority">
          <Select value={f.priority} onChange={(e) => set("priority", e.target.value)} options={["low", "normal", "high", "urgent"]} />
        </Field>
        <Field label="Start date"><Input type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} /></Field>
        <Field label="Due date"><Input type="date" value={f.deadline} onChange={(e) => set("deadline", e.target.value)} /></Field>
        <Field label="Estimated hours"><Input type="number" min={0} step={0.5} value={f.estimated_hours} onChange={(e) => set("estimated_hours", e.target.value)} /></Field>
      </div>
      <Field label="Assignees" hint={restrict ? "Only members of the project team can be assigned." : undefined}>
        <MultiUserSelect value={f.assignee_ids} onChange={(v) => set("assignee_ids", v)}
          filter={restrict ? (u) => memberIds.has(u.id) : undefined} />
      </Field>
      <Field label="Description"><Textarea value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
      <div className="space-y-2">
        <Checkbox label="Requires approval by a specific reviewer" checked={f.needs_reviewer} onChange={(v) => set("needs_reviewer", v)} />
        {f.needs_reviewer
          ? <UserSelect value={f.reviewer_id} onChange={(v) => set("reviewer_id", v)} placeholder="Select reviewer…" exclude={f.assignee_ids} />
          : <div className="text-[11px] text-muted">Submitted work is reviewed by the project manager by default.</div>}
      </div>
      <Field label="Attached files" hint="Attaching a file authorizes the assignees to open it.">
        <FilePicker value={f.files} onChange={(v) => set("files", v)} projectId={f.project_id} requireAction="share" />
      </Field>
    </Modal>
  );
}

// ---------------------------------------------------------------- meetings
const MEETING_KINDS = ["internal", "client", "site_visit", "review", "submission"];

export function MeetingFormModal({ open, onClose, projectId, onCreated }: {
  open: boolean; onClose: () => void; projectId?: number | null; onCreated?: (m: any) => void;
}) {
  const blank = () => ({ title: "", kind: "internal", project_id: projectId ?? (null as number | null), starts_at: "", ends_at: "",
    location: "", agenda: "", external_attendees: "", attendee_ids: [] as number[] });
  const [f, setF] = useState(blank);
  useEffect(() => { if (open) setF(blank()); }, [open, projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const create = useAct(() => post("/meetings", {
    title: f.title.trim(), kind: f.kind, project_id: f.project_id, starts_at: localToISO(f.starts_at),
    ends_at: localToISO(f.ends_at), location: f.location, agenda: f.agenda, external_attendees: f.external_attendees,
    attendee_ids: f.attendee_ids,
  }), { ok: "Meeting scheduled", invalidate: [["meetings"], ["calendar"], ["dashboard"]], onDone: (m) => { onClose(); onCreated?.(m); } });
  return (
    <Modal open={open} onClose={onClose} title="New meeting" wide footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.title.trim() || !f.starts_at || create.isPending} onClick={() => create.mutate(undefined)}>Schedule</Button>
    </>}>
      <Field label="Title"><Input value={f.title} onChange={(e) => set("title", e.target.value)} autoFocus /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type"><Select value={f.kind} onChange={(e) => set("kind", e.target.value)} options={MEETING_KINDS} /></Field>
        <Field label="Project">
          {projectId ? <Input value={`Project #${projectId}`} disabled /> : <ProjectSelect value={f.project_id} onChange={(v) => set("project_id", v)} placeholder="No project" />}
        </Field>
        <Field label="Starts"><Input type="datetime-local" value={f.starts_at} onChange={(e) => set("starts_at", e.target.value)} /></Field>
        <Field label="Ends"><Input type="datetime-local" value={f.ends_at} onChange={(e) => set("ends_at", e.target.value)} /></Field>
      </div>
      <Field label="Location"><Input value={f.location} onChange={(e) => set("location", e.target.value)} /></Field>
      <Field label="Attendees"><MultiUserSelect value={f.attendee_ids} onChange={(v) => set("attendee_ids", v)} /></Field>
      <Field label="External attendees"><Input value={f.external_attendees} onChange={(e) => set("external_attendees", e.target.value)} placeholder="Client, consultants…" /></Field>
      <Field label="Agenda"><Textarea value={f.agenda} onChange={(e) => set("agenda", e.target.value)} /></Field>
    </Modal>
  );
}

/** View / edit minutes, decisions and action items; convert action items into tasks. */
export function MeetingDetailModal({ meetingId, onClose }: { meetingId: number | null; onClose: () => void }) {
  const { data: m, error } = useQuery({ queryKey: ["meeting", meetingId], queryFn: () => get<any>(`/meetings/${meetingId}`), enabled: !!meetingId });
  const [edit, setEdit] = useState<any>(null);
  const [newItem, setNewItem] = useState("");
  const [conv, setConv] = useState<{ index: number; assignee_id: number | null; deadline: string } | null>(null);
  useEffect(() => {
    if (m) setEdit({ agenda: m.agenda ?? "", minutes: m.minutes ?? "", decisions: m.decisions ?? "", action_items: m.action_items ?? [] });
  }, [m]);
  const inv = [["meeting", meetingId], ["meetings"], ["calendar"]];
  const save = useAct((items?: any[]) => patch(`/meetings/${meetingId}`, { ...edit, action_items: items ?? edit.action_items }),
    { ok: "Meeting saved", invalidate: inv });
  const toTask = useAct(() => post(`/meetings/${meetingId}/action-to-task`, { index: conv!.index, assignee_id: conv!.assignee_id, deadline: conv!.deadline || null }),
    { ok: (r) => `Task #${r.task_id} created`, invalidate: [...inv, ["tasks"]], onDone: () => setConv(null) });
  const itemsDirty = !!m && !!edit && JSON.stringify(edit.action_items) !== JSON.stringify(m.action_items ?? []);
  if (!meetingId) return null;
  return (
    <Modal open onClose={onClose} title={m?.title ?? "Meeting"} wide footer={<>
      <Button variant="ghost" onClick={onClose}>Close</Button>
      {edit && <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate(undefined)}>Save minutes</Button>}
    </>}>
      {error && <div className="text-danger text-[12px]">{errMsg(error)}</div>}
      {m && edit && (
        <>
          <KV items={[
            ["Type", titleCase(m.kind)],
            ["When", `${fmtDateTime(m.starts_at)}${m.ends_at ? " – " + fmtDateTime(m.ends_at) : ""}`],
            ["Project", m.project ? <Link to={`/projects/${m.project.id}?tab=meetings`} className="underline">{m.project.code} · {m.project.name}</Link> : "—"],
            ["Location", m.location || "—"],
            ["Attendees", (m.attendees ?? []).map((a: any) => a?.name).filter(Boolean).join(", ") || "—"],
            ["External", m.external_attendees || "—"],
          ]} />
          <Field label="Agenda"><Textarea value={edit.agenda} onChange={(e) => setEdit({ ...edit, agenda: e.target.value })} /></Field>
          <Field label="Minutes"><Textarea value={edit.minutes} onChange={(e) => setEdit({ ...edit, minutes: e.target.value })} className="min-h-[110px]" /></Field>
          <Field label="Decisions"><Textarea value={edit.decisions} onChange={(e) => setEdit({ ...edit, decisions: e.target.value })} /></Field>
          <Section title="Action items">
            <ul className="border border-line divide-y divide-line">
              {edit.action_items.map((it: any, i: number) => (
                <li key={i} className="px-2 py-1.5 text-[12.5px] flex items-center gap-2">
                  <span className="flex-1">{it.text}</span>
                  {it.task_id ? <Link to={`/tasks/${it.task_id}`} className="underline text-[12px]">Task #{it.task_id}</Link>
                    : m.project_id ? <Button size="sm" onClick={() => setConv({ index: i, assignee_id: null, deadline: "" })}
                      disabled={itemsDirty} title={itemsDirty ? "Save the action items first" : undefined}>Create task</Button>
                    : <span className="text-muted text-[11px]">Link to a project to convert</span>}
                  {!it.task_id && (
                    <Button size="sm" variant="ghost" onClick={() => setEdit({ ...edit, action_items: edit.action_items.filter((_: any, j: number) => j !== i) })}>Remove</Button>
                  )}
                </li>
              ))}
              {!edit.action_items.length && <li className="px-2 py-2 text-muted text-[12px]">No action items.</li>}
            </ul>
            <div className="flex gap-2">
              <Input placeholder="New action item…" value={newItem} onChange={(e) => setNewItem(e.target.value)} aria-label="New action item" />
              <Button disabled={!newItem.trim()} onClick={() => { setEdit({ ...edit, action_items: [...edit.action_items, { text: newItem.trim() }] }); setNewItem(""); }}>Add</Button>
            </div>
            {conv && (
              <div className="border border-line p-2 space-y-2 bg-surface">
                <div className="text-[12px]">Convert “{edit.action_items[conv.index]?.text}” into a task</div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Assignee"><UserSelect value={conv.assignee_id} onChange={(v) => setConv({ ...conv, assignee_id: v })} /></Field>
                  <Field label="Due date"><Input type="date" value={conv.deadline} onChange={(e) => setConv({ ...conv, deadline: e.target.value })} /></Field>
                </div>
                <div className="flex gap-2 justify-end">
                  <Button variant="ghost" onClick={() => setConv(null)}>Cancel</Button>
                  <Button variant="primary" disabled={!conv.assignee_id || toTask.isPending} onClick={() => toTask.mutate(undefined)}>Create task</Button>
                </div>
              </div>
            )}
          </Section>
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- misc
export function useMetaLists() {
  const { data } = useMeta();
  return {
    projectTypes: (data?.project_types ?? []) as string[],
    projectStatuses: (data?.project_statuses ?? []) as string[],
    taskStatuses: (data?.task_statuses ?? []) as string[],
    disciplines: (data?.disciplines ?? []) as string[],
    purposes: (data?.transfer_purposes ?? []) as string[],
    projectRoles: (data?.project_roles ?? []) as string[],
    issueCategories: (data?.site_issue_categories ?? []) as string[],
    drawingStates: (data?.drawing_states ?? []) as string[],
  };
}

export const removeFn = (path: string) => () => del(path);
