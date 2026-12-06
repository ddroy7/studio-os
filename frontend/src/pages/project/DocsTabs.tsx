import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FolderOpen, Plus } from "lucide-react";
import { get, post, qs } from "../../services/api";
import {
  Badge, Button, Checkbox, DataTable, ErrorBox, Field, Input, KV, Modal, Panel, Select, Spinner, Status, Textarea, fmtDate,
  fmtDateTime, fmtSize, titleCase, type Column,
} from "../../components/ui";
import { FilePicker, UserSelect, type FileLite } from "../../components/pickers";
import { FileLink, useAct, useMetaLists } from "./shared";
import type { TabProps } from "./OverviewTab";

// ---------------------------------------------------------------- files
export function FilesTab({ p, pid }: TabProps) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["files", "project", pid, q, category],
    queryFn: () => get<any[]>(`/files${qs({ project_id: pid, q, category, limit: 200 })}`),
  });
  const cats = [...new Set(data.map((f) => f.category).filter(Boolean))];
  const cols: Column<any>[] = [
    { key: "name", label: "File", render: (f) => <div><FileLink id={f.id} name={f.name} /><div className="text-[11px] text-muted truncate max-w-[420px]" title={f.rel_path}>{f.parent_path}</div></div> },
    { key: "category", label: "Category", render: (f) => titleCase(f.category) },
    { key: "revision", label: "Rev", render: (f) => f.revision || "—" },
    { key: "size", label: "Size", className: "num", render: (f) => fmtSize(f.size) },
    { key: "modified", label: "Modified", render: (f) => fmtDateTime(f.modified) },
    { key: "last_change", label: "Change", render: (f) => f.last_change ? <Badge>{f.last_change}</Badge> : "—" },
    { key: "review_status", label: "Review", render: (f) => f.review_status ? <Status value={f.review_status === "for_review" ? "under_review" : f.review_status} /> : "—" },
    { key: "status", label: "Status", render: (f) => <Status value={f.status} /> },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-end justify-between">
        <div className="flex gap-2 items-end">
          <Field label="Search" className="w-64"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="File name…" /></Field>
          <Field label="Category" className="w-40"><Select value={category} onChange={(e) => setCategory(e.target.value)} options={cats} placeholder="Any" /></Field>
        </div>
        <Link to={`/files?project=${pid}`}><Button icon={<FolderOpen size={14} />}>Open in file explorer</Button></Link>
      </div>
      {(p.folders ?? []).length > 0 ? (
        <div className="text-[12px] text-muted">Mapped folders: {p.folders.map((f: any) => `${f.root_name}/${f.rel_path}`).join(" · ")}</div>
      ) : <div className="text-[12px] text-warn">No approved folder mapping for this project yet — files appear here once a storage folder is mapped.</div>}
      <ErrorBox error={error} />
      {isLoading ? <Spinner /> : <DataTable rows={data} columns={cols} filter={false} empty="No authorized files registered for this project." />}
      {data.length >= 200 && <div className="text-[11px] text-muted">Showing the 200 most recently modified files. Use the file explorer for the full tree.</div>}
    </div>
  );
}

// ---------------------------------------------------------------- drawings
const NEXT_STATES: Record<string, string[]> = {
  wip: ["shared", "under_review", "archived"],
  shared: ["wip", "under_review", "archived"],
  under_review: ["wip", "approved"],
  approved: ["issued", "wip", "superseded"],
  issued: ["superseded", "wip"],
  superseded: ["archived"],
  archived: ["wip"],
};

export function DrawingsTab({ p, pid }: TabProps) {
  const { data = [], isLoading, error } = useQuery({ queryKey: ["drawings", pid], queryFn: () => get<any[]>(`/drawings?project_id=${pid}`) });
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [disc, setDisc] = useState("");
  const [state, setState] = useState("");
  const rows = data.filter((d) => (!disc || d.discipline === disc) && (!state || d.status === state));
  const { disciplines, drawingStates } = useMetaLists();
  const cols: Column<any>[] = [
    { key: "drawing_number", label: "Number", render: (d) => <span className="font-mono text-[12px]">{d.drawing_number}</span> },
    { key: "title", label: "Title" },
    { key: "discipline", label: "Discipline", render: (d) => titleCase(d.discipline) },
    { key: "phase", label: "Phase", render: (d) => d.phase || "—" },
    { key: "current_revision", label: "Rev", render: (d) => <span className="font-mono">{d.current_revision || "—"}</span> },
    { key: "file", label: "File", render: (d) => d.file ? <span onClick={(e) => e.stopPropagation()}><FileLink id={d.file.id} name={d.file.name} /></span> : <span className="text-muted">—</span> },
    { key: "prepared_by_name", label: "Prepared", render: (d) => d.prepared_by_name || "—" },
    { key: "issue_date", label: "Issued", render: (d) => fmtDate(d.issue_date) },
    { key: "status", label: "State", render: (d) => <Status value={d.status} /> },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-end justify-between">
        <div className="flex gap-2">
          <Field label="Discipline" className="w-40"><Select value={disc} onChange={(e) => setDisc(e.target.value)} options={disciplines} placeholder="All" /></Field>
          <Field label="State" className="w-40"><Select value={state} onChange={(e) => setState(e.target.value)} options={drawingStates} placeholder="All" /></Field>
        </div>
        <Button variant="primary" icon={<Plus size={14} />} onClick={() => setCreating(true)}>Register drawing</Button>
      </div>
      <ErrorBox error={error} />
      {isLoading ? <Spinner /> : <DataTable rows={rows} columns={cols} onRowClick={(d) => setOpenId(d.id)} empty="No drawings registered." />}
      {creating && <DrawingCreateModal p={p} pid={pid} onClose={() => setCreating(false)} />}
      {openId && <DrawingModal id={openId} p={p} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function DrawingCreateModal({ p, pid, onClose }: TabProps & { onClose: () => void }) {
  const { disciplines } = useMetaLists();
  const [f, setF] = useState({ drawing_number: "", title: "", discipline: "architectural", phase: p.current_phase ?? "", current_revision: "R00",
    issue_purpose: "", checked_by: null as number | null, files: [] as FileLite[], seq: "" });
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const { data: sug } = useQuery({
    queryKey: ["drawing-name", pid, f.discipline, f.seq],
    queryFn: () => get<any>(`/drawings/naming/suggest${qs({ project_id: pid, discipline: f.discipline, number: f.seq, rev: 0 })}`),
    enabled: !!f.seq,
  });
  const create = useAct(() => post("/drawings", {
    project_id: pid, drawing_number: f.drawing_number.trim(), title: f.title.trim(), discipline: f.discipline, phase: f.phase,
    current_revision: f.current_revision, issue_purpose: f.issue_purpose, checked_by: f.checked_by, file_id: f.files[0]?.id ?? null,
  }), { ok: "Drawing registered", invalidate: [["drawings", pid]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Register drawing" wide footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.drawing_number.trim() || !f.title.trim() || create.isPending} onClick={() => create.mutate(undefined)}>Register</Button>
    </>}>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Discipline"><Select value={f.discipline} onChange={(e) => set("discipline", e.target.value)} options={disciplines} /></Field>
        <Field label="Sheet number" hint="Used for the naming suggestion"><Input value={f.seq} onChange={(e) => set("seq", e.target.value)} placeholder="A101" /></Field>
        <Field label="Revision"><Input value={f.current_revision} onChange={(e) => set("current_revision", e.target.value)} /></Field>
      </div>
      <Field label="Drawing number" hint={sug ? `${sug.suggested} — ${sug.note}` : undefined}>
        <div className="flex gap-2">
          <Input value={f.drawing_number} onChange={(e) => set("drawing_number", e.target.value)} />
          {sug && <Button onClick={() => set("drawing_number", String(sug.suggested).replace(/-R\d+$/, ""))}>Use suggestion</Button>}
        </div>
      </Field>
      <Field label="Title"><Input value={f.title} onChange={(e) => set("title", e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Phase"><Select value={f.phase} onChange={(e) => set("phase", e.target.value)} options={(p.phases ?? []).map((ph: any) => ({ value: ph.name, label: ph.name }))} placeholder="—" /></Field>
        <Field label="Checker"><UserSelect value={f.checked_by} onChange={(v) => set("checked_by", v)} placeholder="Not set" /></Field>
      </div>
      <Field label="Linked file"><FilePicker value={f.files} onChange={(v) => set("files", v.slice(-1))} projectId={pid} /></Field>
    </Modal>
  );
}

function DrawingModal({ id, p, onClose }: { id: number; p: any; onClose: () => void }) {
  const { data: d, error } = useQuery({ queryKey: ["drawing", id], queryFn: () => get<any>(`/drawings/${id}`) });
  const [f, setF] = useState({ status: "", revision: "", issue_purpose: "", note: "", files: [] as FileLite[] });
  const { purposes } = useMetaLists();
  useEffect(() => { if (d) setF((x) => ({ ...x, status: NEXT_STATES[d.status]?.[0] ?? "", revision: d.current_revision ?? "" })); }, [d]);
  const move = useAct(() => post(`/drawings/${id}/state`, {
    status: f.status, revision: f.revision || null, issue_purpose: f.issue_purpose, note: f.note, file_id: f.files[0]?.id ?? null,
  }), { ok: (r) => `Drawing now ${titleCase(r.status)}`, invalidate: [["drawing", id], ["drawings", p.id]],
    onDone: () => setF((x) => ({ ...x, note: "", files: [] })) });
  return (
    <Modal open onClose={onClose} wide title={d ? `${d.drawing_number} · ${d.title}` : "Drawing"}>
      <ErrorBox error={error} />
      {d && (
        <>
          <div className="grid md:grid-cols-2 gap-4">
            <KV items={[["State", <Status value={d.status} />], ["Revision", <span className="font-mono">{d.current_revision}</span>], ["Discipline", titleCase(d.discipline)],
              ["Phase", d.phase || "—"], ["File", d.file ? <FileLink id={d.file.id} name={d.file.name} /> : "—"]]} />
            <KV items={[["Prepared by", d.prepared_by_name || "—"], ["Checked by", d.checked_by_name || "—"], ["Approved by", d.approved_by_name || "—"],
              ["Issue date", fmtDate(d.issue_date)], ["Issue purpose", d.issue_purpose ? titleCase(d.issue_purpose) : "—"]]} />
          </div>
          <Panel title="Change state" className="!bg-surface">
            <div className="grid grid-cols-3 gap-2">
              <Field label="New state"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={NEXT_STATES[d.status] ?? []} /></Field>
              <Field label="Revision"><Input value={f.revision} onChange={(e) => setF({ ...f, revision: e.target.value })} /></Field>
              {f.status === "issued"
                ? <Field label="Issue purpose"><Select value={f.issue_purpose} onChange={(e) => setF({ ...f, issue_purpose: e.target.value })} options={purposes} placeholder="—" /></Field>
                : <div />}
            </div>
            <Field label="Note" className="mt-2"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
            <Field label="Replace linked file (optional)" className="mt-2"><FilePicker value={f.files} onChange={(v) => setF({ ...f, files: v.slice(-1) })} projectId={p.id} /></Field>
            <div className="text-[11px] text-muted mt-1">Approving records the file checksum; issuing creates an immutable snapshot. Only authorized reviewers can approve or issue, and not for drawings they prepared.</div>
            <div className="flex justify-end mt-2"><Button variant="primary" disabled={!f.status || move.isPending} onClick={() => move.mutate(undefined)}>Apply</Button></div>
          </Panel>
          <Panel title="Revision history" pad={false}>
            <table className="ds">
              <thead><tr><th>When</th><th>Rev</th><th>State</th><th>By</th><th>Purpose</th><th>Checksum (snapshot)</th><th>Note</th></tr></thead>
              <tbody>
                {(d.history ?? []).map((h: any) => (
                  <tr key={h.id}>
                    <td className="whitespace-nowrap">{fmtDateTime(h.at)}</td>
                    <td className="font-mono">{h.revision}</td>
                    <td><Status value={h.status} /></td>
                    <td>{h.user}</td>
                    <td>{h.issue_purpose ? titleCase(h.issue_purpose) : "—"}</td>
                    <td className="font-mono text-[11px]" title={h.sha256}>{h.sha256 ? `${h.sha256.slice(0, 16)}…` : "—"}{h.file_version_id && <span className="text-muted"> v#{h.file_version_id}</span>}</td>
                    <td className="text-[12px]">{h.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- transmittals
export function TransmittalsTab({ p, pid }: TabProps) {
  const nav = useNavigate();
  const { data = [], isLoading, error } = useQuery({ queryKey: ["transmittals", pid], queryFn: () => get<any[]>(`/transmittals?project_id=${pid}`) });
  const [creating, setCreating] = useState(false);
  const cols: Column<any>[] = [
    { key: "number", label: "Number", render: (t) => <Link to={`/transmittals/${t.id}`} className="font-mono text-[12px] hover:underline">{t.number}</Link> },
    { key: "subject", label: "Subject" },
    { key: "recipient_name", label: "Recipient", render: (t) => [t.recipient_name, t.organization].filter(Boolean).join(", ") || "—" },
    { key: "purpose", label: "Purpose", render: (t) => titleCase(t.purpose) },
    { key: "document_count", label: "Docs", className: "num" },
    { key: "issue_date", label: "Date", render: (t) => fmtDate(t.issue_date) },
    { key: "sender_name", label: "Sender" },
    { key: "status", label: "Status", render: (t) => <Status value={t.status} /> },
  ];
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button variant="primary" icon={<Plus size={14} />} onClick={() => setCreating(true)}>New transmittal</Button></div>
      <ErrorBox error={error} />
      {isLoading ? <Spinner /> : <DataTable rows={data} columns={cols} onRowClick={(t) => nav(`/transmittals/${t.id}`)} empty="No transmittals for this project." />}
      {creating && <TransmittalCreateModal p={p} pid={pid} onClose={() => setCreating(false)} />}
    </div>
  );
}

function TransmittalCreateModal({ p, pid, onClose }: TabProps & { onClose: () => void }) {
  const nav = useNavigate();
  const { purposes } = useMetaLists();
  const { data: drawings = [] } = useQuery({ queryKey: ["drawings", pid], queryFn: () => get<any[]>(`/drawings?project_id=${pid}`) });
  const [f, setF] = useState({ subject: "", purpose: "for_information", organization: "", recipient_name: "", recipient_contact: "",
    consultant_id: "", issue_date: "", delivery_method: "", remarks: "", drawing_ids: [] as number[], files: [] as FileLite[] });
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const create = useAct(() => post("/transmittals", {
    project_id: pid, subject: f.subject.trim(), purpose: f.purpose, organization: f.organization, recipient_name: f.recipient_name,
    recipient_contact: f.recipient_contact, consultant_id: f.consultant_id ? Number(f.consultant_id) : null,
    client_id: !f.consultant_id && p.client_id ? p.client_id : null, issue_date: f.issue_date || null,
    delivery_method: f.delivery_method, remarks: f.remarks,
    documents: [...f.drawing_ids.map((id) => ({ drawing_id: id })), ...f.files.map((x) => ({ file_id: x.id }))],
  }), { ok: (r) => `${r.number} drafted`, invalidate: [["transmittals", pid]], onDone: (r) => { onClose(); nav(`/transmittals/${r.id}`); } });
  return (
    <Modal open onClose={onClose} title="New transmittal (draft)" wide footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.subject.trim() || create.isPending} onClick={() => create.mutate(undefined)}>Create draft</Button>
    </>}>
      <Field label="Subject"><Input value={f.subject} onChange={(e) => set("subject", e.target.value)} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Purpose"><Select value={f.purpose} onChange={(e) => set("purpose", e.target.value)} options={purposes} /></Field>
        <Field label="Issue date"><Input type="date" value={f.issue_date} onChange={(e) => set("issue_date", e.target.value)} /></Field>
        <Field label="Delivery method"><Input value={f.delivery_method} onChange={(e) => set("delivery_method", e.target.value)} placeholder="Email, hand delivery…" /></Field>
        <Field label="Consultant"><Select value={f.consultant_id} onChange={(e) => set("consultant_id", e.target.value)}
          options={(p.consultants ?? []).map((c: any) => ({ value: c.id, label: c.name }))} placeholder={p.client_name ? `Client: ${p.client_name}` : "—"} /></Field>
        <Field label="Organization"><Input value={f.organization} onChange={(e) => set("organization", e.target.value)} /></Field>
        <Field label="Recipient name"><Input value={f.recipient_name} onChange={(e) => set("recipient_name", e.target.value)} /></Field>
      </div>
      <Field label="Recipient contact"><Input value={f.recipient_contact} onChange={(e) => set("recipient_contact", e.target.value)} /></Field>
      <Field label="Drawings from the register">
        <div className="max-h-40 overflow-y-auto border border-line p-2 space-y-1">
          {drawings.map((d) => (
            <div key={d.id}><Checkbox label={<span className="text-[12.5px]"><span className="font-mono">{d.drawing_number}</span> {d.title} <span className="text-muted">{d.current_revision} · {titleCase(d.status)}</span></span>}
              checked={f.drawing_ids.includes(d.id)} onChange={(v) => set("drawing_ids", v ? [...f.drawing_ids, d.id] : f.drawing_ids.filter((x) => x !== d.id))} /></div>
          ))}
          {!drawings.length && <div className="text-muted text-[12px]">No drawings registered.</div>}
        </div>
      </Field>
      <Field label="Other documents"><FilePicker value={f.files} onChange={(v) => set("files", v)} projectId={pid} /></Field>
      <Field label="Remarks"><Textarea value={f.remarks} onChange={(e) => set("remarks", e.target.value)} /></Field>
    </Modal>
  );
}
