import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { LayoutGrid, Plus, Table2 } from "lucide-react";
import { get, post, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import {
  Badge, Button, DataTable, Empty, ErrorBox, Field, Input, Modal, Page, PageHeader, Progress, Select, Spinner, Status, Textarea,
  fmtDate, titleCase, type Column,
} from "../components/ui";
import { UserSelect } from "../components/pickers";
import { OriginBadge, useAct, useMetaLists } from "./project/shared";

export default function Projects() {
  const { has } = useAuth();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { projectTypes, projectStatuses } = useMetaLists();
  const [f, setF] = useState({ status: "", project_type: "", client: "", manager: "", q: "", mine: false });
  const [view, setView] = useState<"table" | "grid">("table");
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["projects", f.status, f.project_type, f.mine],
    queryFn: () => get<any[]>(`/projects${qs({ status: f.status, project_type: f.project_type, mine: f.mine })}`),
  });
  const clients = useMemo(() => [...new Set(data.map((p) => p.client_name).filter(Boolean))].sort(), [data]);
  const managers = useMemo(() => {
    const m = new Map<number, string>();
    data.forEach((p) => p.manager && m.set(p.manager.id, p.manager.name));
    return [...m].map(([value, label]) => ({ value, label }));
  }, [data]);
  const rows = data.filter((p) => (!f.client || p.client_name === f.client) && (!f.manager || String(p.manager?.id) === f.manager)
    && (!f.q || `${p.code} ${p.name} ${p.location} ${p.client_name} ${(p.aliases ?? []).join(" ")}`.toLowerCase().includes(f.q.toLowerCase())));

  const cols: Column<any>[] = [
    { key: "code", label: "Code", width: "120px", render: (p) => <span className="font-mono text-[12px]">{p.code}</span> },
    { key: "name", label: "Project", render: (p) => (
      <div><Link to={`/projects/${p.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{p.name}</Link>
        <span className="ml-1.5"><OriginBadge origin={p.data_origin} source={p.source} /></span>
        {p.location && <div className="text-[11px] text-muted">{p.location}</div>}</div>) },
    { key: "client_name", label: "Client", render: (p) => p.client_name || "—" },
    { key: "project_type", label: "Type", render: (p) => titleCase(p.project_type) },
    { key: "manager", label: "Manager", sort: (p) => p.manager?.name ?? "", render: (p) => p.manager?.name ?? "—" },
    { key: "current_phase", label: "Phase", render: (p) => p.current_phase || "—" },
    { key: "progress", label: "Progress", width: "120px", render: (p) => (
      <div className="flex items-center gap-1.5"><Progress value={p.progress} /><span className="text-[11px] num text-muted w-8 text-right">{p.progress}%</span></div>) },
    { key: "open_tasks", label: "Open / overdue", className: "num", render: (p) => (
      <span>{p.open_tasks}{p.overdue_tasks > 0 && <span className="text-danger"> / {p.overdue_tasks}</span>}</span>) },
    { key: "target_date", label: "Target", render: (p) => fmtDate(p.target_date) },
    { key: "status", label: "Status", render: (p) => <Status value={p.status} /> },
  ];

  const closeNew = () => { sp.delete("new"); setSp(sp, { replace: true }); };

  return (
    <>
      <PageHeader title="Projects" subtitle={`${rows.length} of ${data.length} projects`}
        actions={<>
          <div className="flex border border-line-strong rounded-sm" role="group" aria-label="View">
            <Button className="border-0" variant={view === "table" ? "primary" : "ghost"} icon={<Table2 size={14} />} onClick={() => setView("table")}>Table</Button>
            <Button className="border-0" variant={view === "grid" ? "primary" : "ghost"} icon={<LayoutGrid size={14} />} onClick={() => setView("grid")}>Grid</Button>
          </div>
          {has("projects.create") && <Button variant="primary" icon={<Plus size={14} />} onClick={() => setSp({ new: "1" })}>New project</Button>}
        </>} />
      <Page>
        <div className="flex flex-wrap gap-2 items-end">
          <Field label="Search" className="w-60"><Input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Code, name, location, alias…" /></Field>
          <Field label="Status" className="w-36"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={projectStatuses} placeholder="Any" /></Field>
          <Field label="Type" className="w-40"><Select value={f.project_type} onChange={(e) => setF({ ...f, project_type: e.target.value })} options={projectTypes} placeholder="Any" /></Field>
          <Field label="Client" className="w-48"><Select value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })} options={clients.map((c) => ({ value: c, label: c }))} placeholder="Any" /></Field>
          <Field label="Manager" className="w-44"><Select value={f.manager} onChange={(e) => setF({ ...f, manager: e.target.value })} options={managers} placeholder="Any" /></Field>
          <label className="inline-flex items-center gap-2 h-8 text-[12.5px]">
            <input type="checkbox" checked={f.mine} onChange={(e) => setF({ ...f, mine: e.target.checked })} className="accent-[var(--ds-text)]" /> My projects only
          </label>
        </div>
        <ErrorBox error={error} />
        {isLoading ? <Spinner /> : view === "table" ? (
          <DataTable rows={rows} columns={cols} filter={false} onRowClick={(p) => nav(`/projects/${p.id}`)} empty="No projects match these filters." />
        ) : rows.length ? (
          <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
            {rows.map((p) => (
              <Link key={p.id} to={`/projects/${p.id}`} className="border border-line p-3 hover:border-line-strong bg-bg block space-y-2">
                <div className="flex justify-between gap-2 items-start">
                  <span className="font-mono text-[11px] text-muted">{p.code}</span><Status value={p.status} />
                </div>
                <div className="font-semibold leading-tight">{p.name}</div>
                <div className="text-[12px] text-muted">{[p.client_name, titleCase(p.project_type), p.location].filter(Boolean).join(" · ")}</div>
                <Progress value={p.progress} />
                <div className="flex justify-between text-[11px] text-muted">
                  <span>{p.current_phase || "—"}</span><span className="num">{p.progress}%</span>
                </div>
                <div className="flex gap-1.5 flex-wrap items-center text-[11px]">
                  <span>{p.manager?.name ?? "No manager"}</span>
                  {p.overdue_tasks > 0 && <Badge tone="danger">{p.overdue_tasks} overdue</Badge>}
                  <OriginBadge origin={p.data_origin} source={p.source} />
                </div>
              </Link>
            ))}
          </div>
        ) : <Empty>No projects match these filters.</Empty>}
      </Page>
      {has("projects.create") && <CreateProjectModal open={sp.get("new") === "1"} onClose={closeNew} />}
    </>
  );
}

function CreateProjectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { has } = useAuth();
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
      <Button variant="primary" disabled={!f.name.trim() || create.isPending} onClick={() => create.mutate(undefined)}>Create project</Button>
    </>}>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Project code" hint={next ? `Suggested: ${next.code} (leave blank to use it)` : undefined}>
          <Input value={f.code} onChange={(e) => set("code", e.target.value)} placeholder={next?.code} />
        </Field>
        <Field label="Project name" className="col-span-2"><Input value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus /></Field>
        <Field label="Type"><Select value={f.project_type} onChange={(e) => set("project_type", e.target.value)} options={projectTypes} /></Field>
        <Field label="Status"><Select value={f.status} onChange={(e) => set("status", e.target.value)} options={projectStatuses} /></Field>
        <Field label="Priority"><Select value={f.priority} onChange={(e) => set("priority", e.target.value)} options={["low", "normal", "high", "urgent"]} /></Field>
        <Field label="Client"><Select value={f.client_id} onChange={(e) => set("client_id", e.target.value)} options={clients.map((c) => ({ value: c.id, label: c.name }))} placeholder="No client yet" /></Field>
        <Field label="Project manager" className="col-span-2">
          <UserSelect value={f.manager_id} onChange={(v) => set("manager_id", v)} placeholder={has("projects.manage_all") ? "Select manager…" : "Select manager…"} />
        </Field>
        <Field label="Start date"><Input type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} /></Field>
        <Field label="Target completion"><Input type="date" value={f.target_date} onChange={(e) => set("target_date", e.target.value)} /></Field>
        <Field label="Location"><Input value={f.location} onChange={(e) => set("location", e.target.value)} /></Field>
      </div>
      <Field label="Phase template">
        <Select value={f.template_key} onChange={(e) => set("template_key", e.target.value)} options={templates.map((t) => ({ value: t.key, label: t.name }))} placeholder="No phases (add later)" />
      </Field>
      {tpl && (
        <ol className="text-[12px] border border-line p-2 grid grid-cols-2 gap-x-4 gap-y-0.5 list-decimal list-inside">
          {tpl.phases.map((ph: any) => <li key={ph.name}>{ph.name}{ph.requires_approval && <span className="text-muted"> · approval</span>}</li>)}
        </ol>
      )}
      <Field label="Aliases" hint="Comma separated — other names used for this project in folders and conversations."><Input value={f.aliases} onChange={(e) => set("aliases", e.target.value)} /></Field>
      <Field label="Description"><Textarea value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
    </Modal>
  );
}
