import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Building2, CalendarDays, FolderKanban, LayoutGrid, Plus, Table2, User } from "lucide-react";
import { get, post, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import {
  Button, Checkbox, DataTable, Empty, ErrorBox, Field, Input, Modal, Page, PageHeader, Progress, Segmented, Select, Spinner, Status,
  Textarea, cx, fmtDate, sentence, todayISO, type Column,
} from "../components/ui";
import { UserSelect } from "../components/pickers";
import { OriginBadge, useAct, useMetaLists } from "./project/shared";

const VIEW_KEY = "ds.projects.view";
type View = "table" | "grid";
const CLOSED = ["completed", "archived", "cancelled"];
/** A project is late when its target date has passed and it is still open. */
const isLate = (p: any, today: string) => !!p.target_date && p.target_date < today && !CLOSED.includes(p.status);
/** Up to two letters from the project name for the neutral placeholder tile (no images are invented). */
const initials = (name?: string) => (name ?? "").split(/[\s\-–]+/).filter((w) => /^[A-Za-z0-9]/.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "—";

export default function Projects() {
  const { has } = useAuth();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { projectTypes, projectStatuses } = useMetaLists();
  const [f, setF] = useState({ status: "", project_type: "", client: "", manager: "", q: "", mine: false });
  const [view, setViewState] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "table"));
  const setView = (v: View) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ } };
  const today = todayISO();
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["projects", f.status, f.project_type, f.mine],
    queryFn: () => get<any[]>(`/projects${qs({ status: f.status, project_type: f.project_type, mine: f.mine })}`),
  });
  const clients = useMemo(() => [...new Set(data.map((p) => p.client_name).filter(Boolean))].sort(), [data]);
  const managers = useMemo(() => {
    const m = new Map<number, string>();
    data.forEach((p) => p.manager && m.set(p.manager.id, p.manager.name));
    return [...m].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [data]);
  const rows = data.filter((p) => (!f.client || p.client_name === f.client) && (!f.manager || String(p.manager?.id) === f.manager)
    && (!f.q || `${p.code} ${p.name} ${p.location} ${p.client_name} ${(p.aliases ?? []).join(" ")}`.toLowerCase().includes(f.q.toLowerCase())));
  const filtered = !!(f.status || f.project_type || f.client || f.manager || f.q || f.mine);

  const cols: Column<any>[] = [
    { key: "code", label: "Code", width: "128px", render: (p) => <span className="font-mono text-[12.5px] whitespace-nowrap">{p.code}</span> },
    { key: "name", label: "Project", render: (p) => (
      <div className="min-w-[180px]">
        <span className="inline-flex items-center gap-1.5 flex-wrap">
          <Link to={`/projects/${p.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{p.name}</Link>
          <OriginBadge origin={p.data_origin} source={p.source} />
        </span>
        <div className="text-[12.5px] text-muted">{[sentence(p.project_type), p.location].filter(Boolean).join(" · ")}</div>
      </div>) },
    { key: "client_name", label: "Client", render: (p) => p.client_name ? <span className="block min-w-[120px]">{p.client_name}</span> : <span className="text-muted">—</span> },
    { key: "current_phase", label: "Phase", render: (p) => p.current_phase || <span className="text-muted">—</span> },
    { key: "status", label: "Status", render: (p) => <Status value={p.status} /> },
    { key: "progress", label: "Progress", width: "140px", align: "right", render: (p) => (
      <Progress value={p.progress} showValue tone="auto" overdue={isLate(p, today)} label={`Progress of ${p.name}`} className="min-w-[100px]" />) },
    { key: "open_tasks", label: "Open tasks", align: "right", width: "96px", render: (p) => (
      <span className="whitespace-nowrap">{p.open_tasks}
        {p.overdue_tasks > 0 && <span className="text-danger block text-[12px]">{p.overdue_tasks} overdue</span>}</span>) },
    { key: "target_date", label: "Target date", align: "right", width: "130px", render: (p) => isLate(p, today)
      ? <span className="text-danger whitespace-nowrap inline-flex flex-col items-end"><span>{fmtDate(p.target_date)}</span>
          <span className="text-[12px] inline-flex items-center gap-1"><AlertTriangle size={12} aria-hidden />Past target</span></span>
      : <span className="whitespace-nowrap">{fmtDate(p.target_date)}</span> },
    { key: "manager", label: "Manager", sort: (p) => p.manager?.name ?? "", render: (p) => p.manager?.name ? <span className="block min-w-[120px]">{p.manager.name}</span> : <span className="text-muted">—</span> },
  ];

  const closeNew = () => { sp.delete("new"); setSp(sp, { replace: true }); };
  const clearFilters = () => setF({ status: "", project_type: "", client: "", manager: "", q: "", mine: false });
  const emptyMsg = filtered ? "No projects match these filters." : "No projects yet.";

  return (
    <>
      <PageHeader title="Projects" subtitle={isLoading ? "Loading…" : filtered ? `${rows.length} of ${data.length} projects` : `${data.length} projects`}
        actions={<>
          <Segmented<View> ariaLabel="Project view" value={view} onChange={setView} options={[
            { key: "table", label: "Table", icon: <Table2 size={14} aria-hidden /> },
            { key: "grid", label: "Grid", icon: <LayoutGrid size={14} aria-hidden /> },
          ]} />
          {has("projects.create") && <Button variant="primary" icon={<Plus size={15} />} onClick={() => setSp({ new: "1" })}>New project</Button>}
        </>} />
      <Page>
        <div className="grid gap-3 items-end grid-cols-2 md:grid-cols-3 xl:grid-cols-[minmax(220px,1.4fr)_repeat(4,minmax(140px,1fr))_auto]">
          <Field label="Search" className="col-span-2 md:col-span-1">
            <Input type="search" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Code, name, location, alias…" />
          </Field>
          <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={projectStatuses} placeholder="Any status" /></Field>
          <Field label="Type"><Select value={f.project_type} onChange={(e) => setF({ ...f, project_type: e.target.value })} options={projectTypes} placeholder="Any type" /></Field>
          <Field label="Client"><Select value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })} options={clients.map((c) => ({ value: c, label: c }))} placeholder="Any client" /></Field>
          <Field label="Manager"><Select value={f.manager} onChange={(e) => setF({ ...f, manager: e.target.value })} options={managers} placeholder="Any manager" /></Field>
          <div className="h-9 flex items-center gap-3 whitespace-nowrap">
            <Checkbox label="My projects only" checked={f.mine} onChange={(v) => setF({ ...f, mine: v })} />
            {filtered && <Button variant="ghost" onClick={clearFilters}>Clear filters</Button>}
          </div>
        </div>
        <ErrorBox error={error} />
        {isLoading ? <Spinner label="Loading projects…" /> : view === "table" ? (
          <DataTable rows={rows} columns={cols} filter={false} caption="Projects" onRowClick={(p) => nav(`/projects/${p.id}`)} empty={emptyMsg} />
        ) : rows.length ? (
          <ul className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(280px,1fr))]" aria-label="Projects">
            {rows.map((p) => <li key={p.id}><ProjectCard p={p} late={isLate(p, today)} /></li>)}
          </ul>
        ) : <Empty icon={<FolderKanban size={22} />} action={filtered ? <Button onClick={clearFilters}>Clear filters</Button> : undefined}>{emptyMsg}</Empty>}
      </Page>
      {has("projects.create") && <CreateProjectModal open={sp.get("new") === "1"} onClose={closeNew} />}
    </>
  );
}

/**
 * Grid card. Shows the project's own cover photo when one is stored (served by /api/projects/{id}/cover);
 * otherwise a neutral monochrome placeholder (code initials + building icon) — never a stock photo.
 */
function ProjectCard({ p, late }: { p: any; late: boolean }) {
  return (
    <Link to={`/projects/${p.id}`} className="group h-full flex flex-col border border-line rounded-sm bg-bg hover:border-line-strong hover:bg-surface/40">
      {p.cover_url ? (
        <div className="relative h-36 bg-surface-2 border-b border-line overflow-hidden" aria-hidden>
          <img src={p.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />
          <span className="absolute left-2.5 top-2 font-mono text-[12px] bg-bg/90 px-1.5 py-0.5 rounded-sm">{p.code}</span>
        </div>
      ) : (
      <div className="relative h-24 bg-surface-2 border-b border-line flex items-center justify-center overflow-hidden" aria-hidden>
        <Building2 size={64} strokeWidth={1} className="absolute right-3 bottom-[-8px] text-line-strong" />
        <span className="text-[28px] font-semibold tracking-tight text-muted">{initials(p.name)}</span>
        <span className="absolute left-3 top-2.5 font-mono text-[12px] text-muted">{p.code}</span>
      </div>
      )}
      <div className="p-4 flex flex-col gap-3 flex-1">
        <div className="space-y-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-[15px] font-semibold leading-snug group-hover:underline">{p.name}</h3>
            <Status value={p.status} />
          </div>
          <div className="text-[12.5px] text-muted">{[p.client_name, sentence(p.project_type), p.location].filter(Boolean).join(" · ") || "—"}</div>
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[12.5px] text-muted gap-2">
            <span className="truncate">{p.current_phase ? `Phase: ${p.current_phase}` : "No current phase"}</span>
          </div>
          <Progress value={p.progress} showValue tone="auto" overdue={late} label={`Progress of ${p.name}`} />
        </div>
        <dl className="mt-auto grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
          <div className="flex items-center gap-1.5 min-w-0"><dt><User size={13} className="text-muted" aria-label="Manager" /></dt>
            <dd className="truncate">{p.manager?.name ?? <span className="text-muted">No manager</span>}</dd></div>
          <div className={cx("flex items-center gap-1.5 justify-end", late && "text-danger")}><dt><CalendarDays size={13} className={late ? "" : "text-muted"} aria-label="Target date" /></dt>
            <dd className="num whitespace-nowrap">{fmtDate(p.target_date)}{late && " · past target"}</dd></div>
          <div className="col-span-2 flex items-center gap-1.5 flex-wrap text-muted">
            <dt className="sr-only">Tasks</dt>
            <dd className="num">{p.open_tasks} open task{p.open_tasks === 1 ? "" : "s"}
              {p.overdue_tasks > 0 && <span className="text-danger"> · <AlertTriangle size={12} className="inline -mt-0.5" aria-hidden /> {p.overdue_tasks} overdue</span>}</dd>
            <OriginBadge origin={p.data_origin} />
          </div>
        </dl>
      </div>
    </Link>
  );
}

function CreateProjectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const { projectTypes, projectStatuses } = useMetaLists();
  const { data: next } = useQuery({ queryKey: ["projects-next-code"], queryFn: () => get<{ code: string }>("/projects/next-code"), enabled: open });
  const { data: templates = [] } = useQuery({ queryKey: ["project-templates"], queryFn: () => get<any[]>("/project-templates"), enabled: open });
  const { data: clients = [] } = useQuery({ queryKey: ["clients-brief"], queryFn: () => get<any[]>("/clients-brief"), enabled: open });
  const blank = { code: "", name: "", template_key: "standard", project_type: "residential", status: "active", priority: "normal",
    client_id: "", manager_id: null as number | null, start_date: "", target_date: "", location: "", description: "", aliases: "" };
  const [f, setF] = useState(blank);
  useEffect(() => { if (open) setF(blank); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const tpl = templates.find((t) => t.key === f.template_key);
  const create = useAct(() => post<{ id: number; code: string }>("/projects", {
    code: f.code.trim() || null, name: f.name.trim(), template_key: f.template_key || null, project_type: f.project_type,
    status: f.status, priority: f.priority, client_id: f.client_id ? Number(f.client_id) : null, manager_id: f.manager_id,
    start_date: f.start_date || null, target_date: f.target_date || null, location: f.location, description: f.description,
    aliases: f.aliases.split(",").map((a) => a.trim()).filter(Boolean),
  }), { ok: (r) => `Project ${r.code} created`, invalidate: [["projects"], ["projects-brief"], ["projects-next-code"]], onDone: (r) => { onClose(); nav(`/projects/${r.id}`); } });
  return (
    <Modal open={open} onClose={onClose} title="New project" wide footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.name.trim()} loading={create.isPending} onClick={() => create.mutate(undefined)}>Create project</Button>
    </>}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Field label="Project code" hint={next ? `Suggested: ${next.code} (leave blank to use it)` : undefined}>
          <Input value={f.code} onChange={(e) => set("code", e.target.value)} placeholder={next?.code} />
        </Field>
        <Field label="Project name" required className="sm:col-span-2"><Input value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus /></Field>
        <Field label="Type"><Select value={f.project_type} onChange={(e) => set("project_type", e.target.value)} options={projectTypes} /></Field>
        <Field label="Status"><Select value={f.status} onChange={(e) => set("status", e.target.value)} options={projectStatuses} /></Field>
        <Field label="Priority"><Select value={f.priority} onChange={(e) => set("priority", e.target.value)} options={["low", "normal", "high", "urgent"]} /></Field>
        <Field label="Client"><Select value={f.client_id} onChange={(e) => set("client_id", e.target.value)} options={clients.map((c) => ({ value: c.id, label: c.name }))} placeholder="No client yet" /></Field>
        <Field label="Project manager" className="sm:col-span-2">
          <UserSelect value={f.manager_id} onChange={(v) => set("manager_id", v)} placeholder="Select manager…" />
        </Field>
        <Field label="Start date"><Input type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} /></Field>
        <Field label="Target completion"><Input type="date" value={f.target_date} onChange={(e) => set("target_date", e.target.value)} /></Field>
        <Field label="Location"><Input value={f.location} onChange={(e) => set("location", e.target.value)} /></Field>
      </div>
      <Field label="Phase template">
        <Select value={f.template_key} onChange={(e) => set("template_key", e.target.value)} options={templates.map((t) => ({ value: t.key, label: t.name }))} placeholder="No phases (add later)" />
      </Field>
      {tpl && (
        <ol className="text-[12.5px] border border-line rounded-sm p-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 list-decimal list-inside" aria-label="Phases in this template">
          {tpl.phases.map((ph: any) => <li key={ph.name}>{ph.name}{ph.requires_approval && <span className="text-muted"> · approval</span>}</li>)}
        </ol>
      )}
      <Field label="Aliases" optional hint="Comma separated — other names used for this project in folders and conversations."><Input value={f.aliases} onChange={(e) => set("aliases", e.target.value)} /></Field>
      <Field label="Description" optional><Textarea value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
    </Modal>
  );
}
