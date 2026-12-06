import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FolderOpen, History, Plus, RefreshCw, Trash2 } from "lucide-react";
import { del, errMsg, get, patch, post, qs } from "../services/api";
import { ProjectSelect } from "../components/pickers";
import { Badge, Button, Checkbox, DataTable, Empty, ErrorBox, Field, Input, KV, Modal, Page, PageHeader, Panel, Progress,
  Select, Spinner, Status, Tabs, Textarea, fmtDateTime, fmtSize, titleCase, toast, type Column } from "../components/ui";

type Tab = "locations" | "mappings" | "duplicates" | "jobs";
const KINDS = [{ value: "local", label: "Local disk" }, { value: "external", label: "External drive" }, { value: "network", label: "Network share (UNC)" }, { value: "nas", label: "NAS" }];

export default function Storage() {
  const [tab, setTab] = useState<Tab>("locations");
  const roots = useQuery({
    queryKey: ["storage-roots"], queryFn: () => get<any[]>("/storage/roots"),
    refetchInterval: (q) => ((q.state.data as any[] | undefined)?.some((r) => ["scanning", "pending"].includes(r.status)) ? 2000 : false),
  });
  const pendingMaps = useQuery({ queryKey: ["storage-mappings", "pending,suggested", null], queryFn: () => get<any[]>(`/storage/mappings${qs({ status: "pending,suggested" })}`) });
  return (
    <>
      <PageHeader title="Storage" subtitle="Approved storage locations, indexing scans and folder-to-project mapping." />
      <Page>
        <Tabs tabs={[
          { key: "locations" as Tab, label: "Locations", count: roots.data?.length },
          { key: "mappings" as Tab, label: "Mapping review", count: pendingMaps.data?.length },
          { key: "duplicates" as Tab, label: "Duplicates" },
          { key: "jobs" as Tab, label: "Scan jobs" },
        ]} value={tab} onChange={setTab} />
        {tab === "locations" && <Locations roots={roots} />}
        {tab === "mappings" && <Mappings roots={roots.data ?? []} />}
        {tab === "duplicates" && <Duplicates roots={roots.data ?? []} />}
        {tab === "jobs" && <Jobs roots={roots.data ?? []} />}
      </Page>
    </>
  );
}

// ------------------------------------------------------------------ locations
function Locations({ roots }: { roots: any }) {
  const qc = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [removeRoot, setRemoveRoot] = useState<any>(null);
  const jobs = useQuery({
    queryKey: ["storage-jobs", null], queryFn: () => get<any[]>("/storage/jobs"),
    refetchInterval: (q) => ((q.state.data as any[] | undefined)?.some((j) => ["queued", "running"].includes(j.status)) ? 1500 : false),
  });
  const scan = useMutation({
    mutationFn: (id: number) => post(`/storage/roots/${id}/scan`),
    onSuccess: () => { toast.ok("Scan queued"); qc.invalidateQueries({ queryKey: ["storage-jobs"] }); qc.invalidateQueries({ queryKey: ["storage-roots"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const remove = useMutation({
    mutationFn: (id: number) => del(`/storage/roots/${id}`),
    onSuccess: () => { toast.ok("Location removed from the index. Files on disk were not touched."); setRemoveRoot(null); qc.invalidateQueries({ queryKey: ["storage-roots"] }); qc.invalidateQueries({ queryKey: ["files"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const latestJob = (rid: number) => (jobs.data ?? []).find((j) => j.storage_root_id === rid);
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div className="text-[12px] text-muted">Only folders explicitly approved here are scanned. Indexing is read-only.</div>
        <Button variant="primary" icon={<Plus size={13} />} onClick={() => setAddOpen(true)}>Add location</Button>
      </div>
      {roots.isLoading ? <Spinner /> : roots.error ? <ErrorBox error={roots.error} /> : (roots.data ?? []).length === 0 ? <Empty>No storage locations registered.</Empty> : (
        <div className="grid gap-3">
          {roots.data.map((r: any) => {
            const j = latestJob(r.id);
            const busy = j && ["queued", "running"].includes(j.status);
            return (
              <Panel key={r.id} title={<span className="flex items-center gap-2">{r.name} <Status value={r.available ? r.status : "disconnected"} /> {r.is_demo && <Badge>Demo</Badge>}</span>}
                actions={<>
                  <Button size="sm" icon={<RefreshCw size={12} className={busy ? "animate-spin" : ""} />} disabled={busy || scan.isPending} onClick={() => scan.mutate(r.id)}>{busy ? "Scanning…" : "Scan now"}</Button>
                  <Button size="sm" onClick={() => setEdit(r)}>Settings</Button>
                  <Button size="sm" variant="ghost" aria-label={`Remove ${r.name}`} onClick={() => setRemoveRoot(r)}><Trash2 size={12} /></Button>
                </>}>
                <div className="grid md:grid-cols-2 gap-4">
                  <KV items={[
                    ["Path", <code className="text-[11.5px] font-mono break-all">{r.path}</code>],
                    ["Type", KINDS.find((k) => k.value === r.kind)?.label ?? r.kind],
                    ["Connection", r.available ? <span className="text-ok">Reachable</span> : <span className="text-danger">Not reachable</span>],
                    ["Monitoring", r.monitoring ? (r.use_watchdog ? "Live watcher + periodic scan" : `Scan every ${r.scan_interval_minutes} min`) : "Disabled"],
                    ...(r.status_message ? [["Message", r.status_message] as [string, string]] : []),
                  ]} />
                  <KV items={[
                    ["Last scan", fmtDateTime(r.last_scan_at)],
                    ["Indexed items", <span className="num">{r.file_count}</span>],
                    ["Exclusions", (r.excluded_patterns ?? []).length ? <span className="text-[12px]">{r.excluded_patterns.join(", ")}</span> : "None"],
                    ["Latest job", j ? <JobLine j={j} /> : "—"],
                  ]} />
                </div>
                {busy && <Progress value={j.status === "queued" ? 5 : 50} className="mt-3" />}
              </Panel>
            );
          })}
        </div>
      )}
      <AddRoot open={addOpen} onClose={() => setAddOpen(false)} />
      {edit && <EditRoot root={edit} onClose={() => setEdit(null)} />}
      <Modal open={!!removeRoot} onClose={() => setRemoveRoot(null)} title={`Remove ${removeRoot?.name ?? ""}?`} footer={<>
        <Button onClick={() => setRemoveRoot(null)}>Cancel</Button>
        <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(removeRoot.id)}>Remove from index</Button>
      </>}>
        <p>This deletes the index for this location, including its file records and folder-to-project mappings.</p>
        <p className="text-muted text-[12px]">Files on disk are never touched. Re-adding the folder later starts a fresh index.</p>
      </Modal>
    </div>
  );
}

function JobLine({ j }: { j: any }) {
  const s = j.stats ?? {};
  return (
    <span className="text-[12px]">
      <Status value={j.status === "done" ? "completed" : j.status === "running" ? "scanning" : j.status} /> {titleCase(j.kind)} · {fmtDateTime(j.finished_at ?? j.started_at)}
      {j.status === "done" && <span className="text-muted"> · {s.files ?? 0} files, {s.new ?? 0} new, {s.modified ?? 0} modified, {s.missing ?? 0} missing</span>}
      {j.message && <span className="text-danger"> · {j.message}</span>}
    </span>
  );
}

function ApprovedFolderWarning() {
  return (
    <div className="border border-warn p-3 text-[12px] flex gap-2">
      <AlertTriangle size={15} className="text-warn shrink-0 mt-0.5" />
      <div>
        <div className="font-semibold">Only explicitly approved folders are scanned.</div>
        <div className="text-muted">Add only the office project-storage folder (or a shared drive) that staff are meant to browse. Files are indexed read-only:
          they are never moved, renamed, modified or deleted. Do not add personal folders, system folders or whole drives.</div>
      </div>
    </div>
  );
}

function AddRoot({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [path, setPath] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState("local");
  const [confirmed, setConfirmed] = useState(false);
  const [browse, setBrowse] = useState(false);
  const m = useMutation({
    mutationFn: () => post("/storage/roots", { path: path.trim(), name: name.trim() || null, kind }),
    onSuccess: () => { toast.ok("Location added; the first scan has been queued"); qc.invalidateQueries({ queryKey: ["storage-roots"] }); qc.invalidateQueries({ queryKey: ["storage-jobs"] }); setPath(""); setName(""); setConfirmed(false); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open={open} onClose={onClose} title="Add storage location" wide footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!path.trim() || !confirmed || m.isPending} onClick={() => m.mutate()}>Add and scan</Button>
    </>}>
      <ApprovedFolderWarning />
      <Field label="Folder path" hint="Absolute path as seen by the server, e.g. D:\Projects or \\SERVER\Share\Projects">
        <div className="flex gap-1.5">
          <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/Volumes/Studio/Projects" />
          <Button type="button" icon={<FolderOpen size={13} />} onClick={() => setBrowse(!browse)}>Browse</Button>
        </div>
      </Field>
      {browse && <ServerBrowser onPick={(p) => { setPath(p); setBrowse(false); }} />}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Label"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Defaults to the folder name" /></Field>
        <Field label="Type"><Select value={kind} onChange={(e) => setKind(e.target.value)} options={KINDS} /></Field>
      </div>
      <Checkbox label="I confirm this folder is approved for indexing by the office." checked={confirmed} onChange={setConfirmed} />
    </Modal>
  );
}

function ServerBrowser({ onPick }: { onPick: (p: string) => void }) {
  const [path, setPath] = useState("");
  const q = useQuery({ queryKey: ["storage-browse", path], queryFn: () => get<any>(`/storage/browse${qs({ path })}`) });
  return (
    <div className="border border-line">
      <div className="px-2 py-1 border-b border-line flex items-center gap-2 text-[12px]">
        <span className="flex-1 truncate font-mono text-[11px]">{path || "Locations"}</span>
        {q.data?.parent !== undefined && path && <Button size="sm" variant="ghost" onClick={() => setPath(q.data?.parent ?? "")}>Up</Button>}
        {path && <Button size="sm" onClick={() => onPick(path)}>Use this folder</Button>}
      </div>
      <div className="max-h-56 overflow-y-auto">
        {q.isLoading && <div className="p-2"><Spinner /></div>}
        {q.error && <div className="p-2"><ErrorBox error={q.error} /></div>}
        {(q.data?.dirs ?? []).map((d: any) => (
          <button key={d.path} type="button" onClick={() => setPath(d.path)} className="w-full text-left px-2 py-1 text-[12px] hover:bg-surface flex items-center gap-1.5">
            <FolderOpen size={12} className="text-muted" />{d.name}
          </button>
        ))}
        {q.data && q.data.dirs?.length === 0 && <div className="p-2 text-muted text-[12px]">No sub-folders.</div>}
      </div>
    </div>
  );
}

function EditRoot({ root, onClose }: { root: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(root.name);
  const [monitoring, setMonitoring] = useState(!!root.monitoring);
  const [watch, setWatch] = useState(!!root.use_watchdog);
  const [interval, setIntervalM] = useState(String(root.scan_interval_minutes ?? 30));
  const [hashMax, setHashMax] = useState(String(root.hash_max_mb ?? 64));
  const [excl, setExcl] = useState((root.excluded_patterns ?? []).join("\n"));
  const m = useMutation({
    mutationFn: () => patch(`/storage/roots/${root.id}`, {
      name, monitoring, use_watchdog: watch, scan_interval_minutes: Number(interval) || 30, hash_max_mb: Number(hashMax) || 0,
      excluded_patterns: excl.split("\n").map((x: string) => x.trim()).filter(Boolean),
    }),
    onSuccess: () => { toast.ok("Settings saved"); qc.invalidateQueries({ queryKey: ["storage-roots"] }); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open onClose={onClose} title={`Settings — ${root.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={m.isPending} onClick={() => m.mutate()}>Save</Button></>}>
      <Field label="Label"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="text-[12px]"><span className="text-muted">Path:</span> <code className="font-mono text-[11.5px] break-all">{root.path}</code></div>
      <div className="flex flex-col gap-1.5">
        <Checkbox label="Monitor this location for changes" checked={monitoring} onChange={setMonitoring} />
        <Checkbox label="Use live file-system watcher (local disks; network shares use periodic scans)" checked={watch} onChange={setWatch} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Scan interval (minutes)"><Input type="number" min={1} value={interval} onChange={(e) => setIntervalM(e.target.value)} /></Field>
        <Field label="Hash files up to (MB)"><Input type="number" min={0} value={hashMax} onChange={(e) => setHashMax(e.target.value)} /></Field>
      </div>
      <Field label="Excluded folders" hint="One relative folder path per line, e.g. 2019_Old_Archive or Project/99_Temp. Excluded folders are not indexed.">
        <Textarea value={excl} onChange={(e) => setExcl(e.target.value)} rows={5} />
      </Field>
    </Modal>
  );
}

// ------------------------------------------------------------------ mappings
function Mappings({ roots }: { roots: any[] }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState("pending,suggested");
  const [rootId, setRootId] = useState<number | null>(null);
  const [choice, setChoice] = useState<Record<number, number | null>>({});
  const [hist, setHist] = useState<any>(null);
  const [manual, setManual] = useState(false);
  const q = useQuery({ queryKey: ["storage-mappings", status, rootId], queryFn: () => get<any[]>(`/storage/mappings${qs({ status, root_id: rootId })}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["storage-mappings"] }); qc.invalidateQueries({ queryKey: ["files"] }); };
  const decide = useMutation({
    mutationFn: (v: { id: number; action: "approve" | "reject" | "reset"; project_id?: number | null }) =>
      v.action === "reset" ? post(`/storage/mappings/${v.id}/reset`) : post(`/storage/mappings/${v.id}/${v.action}`, { project_id: v.project_id ?? null, note: "" }),
    onSuccess: (_d, v) => { toast.ok(v.action === "approve" ? "Mapping approved — files now belong to the project" : v.action === "reject" ? "Suggestion rejected" : "Mapping reset"); refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const exclude = useMutation({
    mutationFn: (m: any) => post(`/storage/roots/${m.storage_root_id}/exclude`, { rel_path: m.rel_path }),
    onSuccess: () => { toast.ok("Folder excluded from indexing"); refresh(); qc.invalidateQueries({ queryKey: ["storage-roots"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const rootName = (id: number) => roots.find((r) => r.id === id)?.name ?? `#${id}`;
  const columns: Column<any>[] = [
    { key: "rel_path", label: "Folder", render: (m) => <span><span className="font-medium">{m.rel_path}</span>{roots.length > 1 && <div className="text-[11px] text-muted">{rootName(m.storage_root_id)}</div>}</span> },
    { key: "suggested", label: "Suggestion", sort: (m) => m.confidence, render: (m) => (
      <div className="min-w-[200px]">
        {m.suggested_project ? <div>{m.suggested_project.code} · {m.suggested_project.name}</div> : <div className="text-muted">No suggestion</div>}
        <div className="flex items-center gap-2 mt-0.5"><Progress value={m.confidence * 100} className="w-16" /><span className="num text-[11px]">{Math.round(m.confidence * 100)}%</span></div>
        <div className="text-[11px] text-muted">{m.reason}</div>
        {(m.project_already_mapped_to ?? []).length > 0 && <div className="text-[11px] text-warn">Project already mapped to: {m.project_already_mapped_to.join(", ")}</div>}
      </div>
    ) },
    { key: "status", label: "Status", render: (m) => <Status value={m.status} /> },
    { key: "project", label: "Mapped project", sort: (m) => m.project?.code ?? "", render: (m) => m.project ? `${m.project.code} · ${m.project.name}` : "—" },
    { key: "decided_at", label: "Decided", className: "num whitespace-nowrap", render: (m) => fmtDateTime(m.decided_at) },
    { key: "actions", label: "", render: (m) => {
      const pid = choice[m.id] !== undefined ? choice[m.id] : (m.project_id ?? m.suggested_project_id);
      return (
        <div className="space-y-1 min-w-[220px]" onClick={(e) => e.stopPropagation()}>
          {m.status !== "excluded" && <ProjectSelect value={pid ?? null} onChange={(v) => setChoice({ ...choice, [m.id]: v })} placeholder="Choose project…" />}
          <div className="flex gap-1 flex-wrap">
            {m.status !== "excluded" && <Button size="sm" variant="primary" disabled={!pid || decide.isPending} onClick={() => decide.mutate({ id: m.id, action: "approve", project_id: pid })}>
              {m.status === "approved" ? "Re-map" : "Approve"}</Button>}
            {!["rejected", "excluded"].includes(m.status) && <Button size="sm" onClick={() => decide.mutate({ id: m.id, action: "reject" })}>Reject</Button>}
            {m.status !== "pending" && <Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: m.id, action: "reset" })}>Reset</Button>}
            {m.status !== "excluded" && <Button size="sm" variant="ghost" onClick={() => { if (confirm(`Exclude “${m.rel_path}” from indexing?`)) exclude.mutate(m); }}>Exclude</Button>}
            <Button size="sm" variant="ghost" aria-label="Mapping history" onClick={() => setHist(m)}><History size={12} /></Button>
          </div>
        </div>
      );
    } },
  ];
  return (
    <div className="space-y-3">
      <div className="flex gap-2 items-end flex-wrap">
        <Field label="Status" className="w-48">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} options={[
            { value: "pending,suggested", label: "Needs review" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" },
            { value: "excluded", label: "Excluded" }, { value: "", label: "All" }]} />
        </Field>
        {roots.length > 1 && (
          <Field label="Location" className="w-56">
            <Select value={rootId ?? ""} onChange={(e) => setRootId(e.target.value ? Number(e.target.value) : null)} options={roots.map((r) => ({ value: r.id, label: r.name }))} placeholder="All locations" />
          </Field>
        )}
        <div className="flex-1" />
        <Button icon={<Plus size={13} />} onClick={() => setManual(true)}>Manual mapping</Button>
      </div>
      <div className="text-[12px] text-muted">Suggestions are never applied automatically. Approving a mapping assigns every file in that folder to the project, which gives the project manager access.</div>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : <DataTable rows={q.data ?? []} columns={columns} empty="No folders in this state." />}
      {hist && <MappingHistory m={hist} onClose={() => setHist(null)} />}
      <ManualMap open={manual} onClose={() => setManual(false)} roots={roots} onDone={refresh} />
    </div>
  );
}

function MappingHistory({ m, onClose }: { m: any; onClose: () => void }) {
  const q = useQuery({ queryKey: ["mapping-history", m.id], queryFn: () => get<any[]>(`/storage/mappings/${m.id}/history`) });
  return (
    <Modal open onClose={onClose} title={`History — ${m.rel_path}`} wide>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : (q.data ?? []).length === 0 ? <Empty>No decisions recorded.</Empty> : (
        <table className="ds">
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>From → to project</th><th>Note</th></tr></thead>
          <tbody>{q.data!.map((h) => (
            <tr key={h.id}><td className="num">{fmtDateTime(h.at)}</td><td>{h.user || "System"}</td><td>{titleCase(h.action)}</td>
              <td className="num">{h.old_project_id ? `#${h.old_project_id}` : "—"} → {h.new_project_id ? `#${h.new_project_id}` : "—"}</td><td>{h.note || "—"}</td></tr>
          ))}</tbody>
        </table>
      )}
    </Modal>
  );
}

function ManualMap({ open, onClose, roots, onDone }: { open: boolean; onClose: () => void; roots: any[]; onDone: () => void }) {
  const [rootId, setRootId] = useState<number | null>(null);
  const [rel, setRel] = useState("");
  const [pid, setPid] = useState<number | null>(null);
  const rid = rootId ?? roots[0]?.id ?? null;
  const m = useMutation({
    mutationFn: () => post("/storage/mappings/manual", { root_id: rid, rel_path: rel.trim(), project_id: pid }),
    onSuccess: () => { toast.ok("Folder mapped to project"); setRel(""); setPid(null); onDone(); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open={open} onClose={onClose} title="Manual folder mapping" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!rid || !rel.trim() || !pid || m.isPending} onClick={() => m.mutate()}>Map folder</Button></>}>
      <Field label="Location"><Select value={rid ?? ""} onChange={(e) => setRootId(Number(e.target.value))} options={roots.map((r) => ({ value: r.id, label: r.name }))} /></Field>
      <Field label="Folder (relative path)" hint="The folder must already be in the index, e.g. 2026_Dhaka_Club_Competition"><Input value={rel} onChange={(e) => setRel(e.target.value)} /></Field>
      <Field label="Project"><ProjectSelect value={pid} onChange={setPid} /></Field>
    </Modal>
  );
}

// ------------------------------------------------------------------ duplicates & jobs
function Duplicates({ roots }: { roots: any[] }) {
  const [rootId, setRootId] = useState<number | null>(null);
  const q = useQuery({ queryKey: ["storage-duplicates", rootId], queryFn: () => get<any[][]>(`/storage/duplicates${qs({ root_id: rootId })}`) });
  return (
    <div className="space-y-3">
      <div className="flex items-end gap-2">
        {roots.length > 1 && (
          <Field label="Location" className="w-56">
            <Select value={rootId ?? ""} onChange={(e) => setRootId(e.target.value ? Number(e.target.value) : null)} options={roots.map((r) => ({ value: r.id, label: r.name }))} placeholder="All locations" />
          </Field>
        )}
        <div className="text-[12px] text-muted">Files with identical content (same checksum) or the same name and size. Review only — nothing is deleted.</div>
      </div>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : (q.data ?? []).length === 0 ? <Empty>No duplicate candidates found.</Empty> : (
        q.data!.map((g, i) => (
          <Panel key={i} title={`${g[0]?.name ?? "Group"} — ${g.length} copies`} pad={false}>
            <table className="ds">
              <thead><tr><th>Path</th><th>Size</th><th>Modified</th><th>Rev</th></tr></thead>
              <tbody>{g.map((f) => (
                <tr key={f.id}><td><Link className="hover:underline" to={`/files?file=${f.id}`}>{f.rel_path}</Link></td><td className="num">{fmtSize(f.size)}</td>
                  <td className="num">{fmtDateTime(f.modified)}</td><td>{f.revision || "—"}</td></tr>
              ))}</tbody>
            </table>
          </Panel>
        ))
      )}
    </div>
  );
}

function Jobs({ roots }: { roots: any[] }) {
  const q = useQuery({
    queryKey: ["storage-jobs", null], queryFn: () => get<any[]>("/storage/jobs"),
    refetchInterval: (qq) => ((qq.state.data as any[] | undefined)?.some((j) => ["queued", "running"].includes(j.status)) ? 1500 : false),
  });
  const rootName = (id: number) => roots.find((r) => r.id === id)?.name ?? `#${id}`;
  const statKeys = ["files", "new", "modified", "renamed", "moved", "missing", "restored", "skipped", "hashed"];
  return q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : (
    <DataTable rows={q.data ?? []} initialSort={{ key: "id", dir: -1 }} columns={[
      { key: "id", label: "#", className: "num" },
      { key: "root", label: "Location", sort: (j) => rootName(j.storage_root_id), render: (j) => rootName(j.storage_root_id) },
      { key: "kind", label: "Kind", render: (j) => titleCase(j.kind) },
      { key: "status", label: "Status", render: (j) => <Status value={j.status === "done" ? "completed" : j.status === "running" ? "scanning" : j.status} /> },
      { key: "started_at", label: "Started", className: "num whitespace-nowrap", render: (j) => fmtDateTime(j.started_at) },
      { key: "finished_at", label: "Finished", className: "num whitespace-nowrap", render: (j) => fmtDateTime(j.finished_at) },
      { key: "stats", label: "Result", render: (j) => (
        <span className="text-[11.5px]">{statKeys.filter((k) => j.stats?.[k]).map((k) => `${j.stats[k]} ${k}`).join(", ") || "—"}{j.message && <span className="text-danger"> · {j.message}</span>}</span>
      ) },
    ]} empty="No scans yet." />
  );
}
