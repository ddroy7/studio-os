import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { MessageSquare, Plus } from "lucide-react";
import { get, patch, post } from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import {
  Badge, Button, DataTable, Empty, ErrorBox, Field, Input, KV, Modal, Panel, Select, Spinner, Status, Textarea, fmtDate,
  fmtDateTime, titleCase, type Column,
} from "../../components/ui";
import { UserSelect } from "../../components/pickers";
import { MeetingDetailModal, MeetingFormModal, localToISO, useAct, useMetaLists } from "./shared";
import { NotesPanel, type TabProps } from "./OverviewTab";

// ---------------------------------------------------------------- meetings
export function MeetingsTab({ pid }: TabProps) {
  const { data = [], isLoading, error } = useQuery({ queryKey: ["meetings", pid], queryFn: () => get<any[]>(`/meetings?project_id=${pid}`) });
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const now = new Date().toISOString();
  const cols: Column<any>[] = [
    { key: "starts_at", label: "When", render: (m) => <span className={m.starts_at >= now ? "font-medium" : "text-muted"}>{fmtDateTime(m.starts_at)}</span> },
    { key: "title", label: "Title" },
    { key: "kind", label: "Type", render: (m) => <Badge tone={m.kind === "client" ? "info" : "muted"}>{titleCase(m.kind)}</Badge> },
    { key: "location", label: "Location", render: (m) => m.location || "—" },
    { key: "attendees", label: "Attendees", sort: (m) => m.attendees?.length ?? 0, render: (m) => (m.attendees ?? []).map((a: any) => a?.name).filter(Boolean).join(", ") || "—" },
    { key: "action_items", label: "Actions", className: "num", sort: (m) => m.action_items?.length ?? 0,
      render: (m) => { const a = m.action_items ?? []; return a.length ? `${a.filter((x: any) => x.task_id).length}/${a.length} → tasks` : "—"; } },
    { key: "minutes", label: "Minutes", render: (m) => m.minutes ? <Badge tone="ok">Recorded</Badge> : <span className="text-muted">—</span> },
  ];
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button variant="primary" icon={<Plus size={14} />} onClick={() => setCreating(true)}>New meeting</Button></div>
      <ErrorBox error={error} />
      {isLoading ? <Spinner /> : <DataTable rows={data} columns={cols} onRowClick={(m) => setOpenId(m.id)} empty="No meetings recorded." />}
      <MeetingFormModal open={creating} onClose={() => setCreating(false)} projectId={pid} onCreated={(m) => setOpenId(m.id)} />
      <MeetingDetailModal meetingId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

// ---------------------------------------------------------------- site reports
export function SiteTab({ p, pid }: TabProps) {
  const { data = [], isLoading, error } = useQuery({ queryKey: ["site-reports", pid], queryFn: () => get<any[]>(`/site-reports?project_id=${pid}`) });
  const { data: issues = [] } = useQuery({ queryKey: ["site-issues", pid], queryFn: () => get<any[]>(`/site-issues?project_id=${pid}`) });
  const [creating, setCreating] = useState(false);
  const [issueFor, setIssueFor] = useState<number | null | "none">(null);
  const [toTask, setToTask] = useState<any>(null);
  const inv = [["site-reports", pid], ["site-issues", pid]];
  const updIssue = useAct(({ id, status }: { id: number; status: string }) => patch(`/site-issues/${id}`, { status }), { ok: "Issue updated", invalidate: inv });
  const loose = issues.filter((i) => !i.site_report_id);
  return (
    <div className="space-y-4">
      <div className="flex justify-end gap-2">
        <Button onClick={() => setIssueFor("none")}>Log issue</Button>
        <Button variant="primary" icon={<Plus size={14} />} onClick={() => setCreating(true)}>New site report</Button>
      </div>
      <ErrorBox error={error} />
      {isLoading && <Spinner />}
      {!isLoading && !data.length && <Empty>No site visit reports yet.</Empty>}
      {data.map((r) => (
        <Panel key={r.id} title={<span>Site visit · {fmtDate(r.visit_date)}</span>}
          actions={<><Status value={r.status} /><Button size="sm" onClick={() => setIssueFor(r.id)}>Add issue</Button></>}>
          <div className="grid md:grid-cols-2 gap-4">
            <KV items={[["Visitor", r.visitor?.name ?? "—"], ["Contractor", r.contractor || "—"], ["Photos", (r.photo_file_ids ?? []).length || "—"]]} />
            <KV items={[["Work progress", r.work_progress || "—"], ["Observations", r.observations || "—"], ["Decisions needed", r.required_decisions || "—"]]} />
          </div>
          <IssueTable issues={issues.filter((i) => i.site_report_id === r.id)} onStatus={(id, status) => updIssue.mutate({ id, status })} onTask={setToTask} canAssign={p.can_assign} />
        </Panel>
      ))}
      {loose.length > 0 && (
        <Panel title="Issues not linked to a report">
          <IssueTable issues={loose} onStatus={(id, status) => updIssue.mutate({ id, status })} onTask={setToTask} canAssign={p.can_assign} />
        </Panel>
      )}
      {creating && <SiteReportModal p={p} pid={pid} onClose={() => setCreating(false)} />}
      {issueFor !== null && <IssueModal pid={pid} reportId={issueFor === "none" ? null : issueFor} onClose={() => setIssueFor(null)} />}
      {toTask && <IssueToTaskModal issue={toTask} pid={pid} onClose={() => setToTask(null)} />}
    </div>
  );
}

function IssueTable({ issues, onStatus, onTask, canAssign }: { issues: any[]; onStatus: (id: number, s: string) => void; onTask: (i: any) => void; canAssign: boolean }) {
  if (!issues.length) return <div className="text-[12px] text-muted mt-3">No issues logged.</div>;
  return (
    <table className="ds mt-3">
      <thead><tr><th>Issue</th><th>Category</th><th>Responsible</th><th>Follow-up</th><th>Status</th><th>Task</th></tr></thead>
      <tbody>
        {issues.map((i) => (
          <tr key={i.id}>
            <td className="text-[12.5px]">{i.description}</td>
            <td>{titleCase(i.category)}</td>
            <td>{i.responsible?.name ?? "—"}</td>
            <td className="whitespace-nowrap">{fmtDate(i.follow_up_date)}</td>
            <td><Select aria-label="Issue status" className="!h-8 !w-28" value={i.status} onChange={(e) => onStatus(i.id, e.target.value)} options={["open", "in_progress", "resolved"]} /></td>
            <td>{i.task_id ? <Link to={`/tasks/${i.task_id}`} className="underline">#{i.task_id}</Link>
              : canAssign ? <Button size="sm" onClick={() => onTask(i)}>Create task</Button> : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SiteReportModal({ p, pid, onClose }: TabProps & { onClose: () => void }) {
  const [f, setF] = useState({ visit_date: new Date().toLocaleDateString("en-CA"), contractor_id: "", work_progress: "", observations: "", required_decisions: "" });
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const contractors: any[] = p.consultants ?? [];
  const save = useAct(() => post("/site-reports", { project_id: pid, ...f, contractor_id: f.contractor_id ? Number(f.contractor_id) : null }),
    { ok: "Site report saved", invalidate: [["site-reports", pid], ["calendar"]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="New site visit report" wide footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.visit_date || save.isPending} onClick={() => save.mutate(undefined)}>Save report</Button>
    </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Visit date"><Input type="date" value={f.visit_date} onChange={(e) => set("visit_date", e.target.value)} /></Field>
        <Field label="Contractor"><Select value={f.contractor_id} onChange={(e) => set("contractor_id", e.target.value)} options={contractors.map((c: any) => ({ value: c.id, label: c.name }))} placeholder="—" /></Field>
      </div>
      <Field label="Work progress"><Textarea value={f.work_progress} onChange={(e) => set("work_progress", e.target.value)} /></Field>
      <Field label="Observations"><Textarea value={f.observations} onChange={(e) => set("observations", e.target.value)} /></Field>
      <Field label="Decisions required"><Textarea value={f.required_decisions} onChange={(e) => set("required_decisions", e.target.value)} /></Field>
    </Modal>
  );
}

function IssueModal({ pid, reportId, onClose }: { pid: number; reportId: number | null; onClose: () => void }) {
  const { issueCategories } = useMetaLists();
  const [f, setF] = useState({ category: "other", description: "", responsible_id: null as number | null, follow_up_date: "" });
  const save = useAct(() => post("/site-issues", { project_id: pid, site_report_id: reportId, category: f.category, description: f.description.trim(),
    responsible_id: f.responsible_id, follow_up_date: f.follow_up_date || null }), { ok: "Issue logged", invalidate: [["site-issues", pid]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Log site issue" footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.description.trim() || save.isPending} onClick={() => save.mutate(undefined)}>Save</Button>
    </>}>
      <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={issueCategories} /></Field>
      <Field label="Description"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Responsible"><UserSelect value={f.responsible_id} onChange={(v) => setF({ ...f, responsible_id: v })} placeholder="—" /></Field>
        <Field label="Follow-up date"><Input type="date" value={f.follow_up_date} onChange={(e) => setF({ ...f, follow_up_date: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function IssueToTaskModal({ issue, pid, onClose }: { issue: any; pid: number; onClose: () => void }) {
  const [a, setA] = useState<number | null>(issue.responsible_id ?? null);
  const [d, setD] = useState(issue.follow_up_date ?? "");
  const m = useAct(() => post(`/site-issues/${issue.id}/to-task`, { assignee_id: a, deadline: d || null }),
    { ok: (r) => `Task #${r.task_id} created`, invalidate: [["site-issues", pid], ["tasks"], ["project", pid]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Create task from issue" footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!a || m.isPending} onClick={() => m.mutate(undefined)}>Create task</Button>
    </>}>
      <p className="text-[12.5px]">{issue.description}</p>
      <Field label="Assignee"><UserSelect value={a} onChange={setA} /></Field>
      <Field label="Due date"><Input type="date" value={d} onChange={(e) => setD(e.target.value)} /></Field>
    </Modal>
  );
}

// ---------------------------------------------------------------- RFIs
export function RfiTab({ pid }: TabProps) {
  const { data = [], isLoading, error } = useQuery({ queryKey: ["rfis", pid], queryFn: () => get<any[]>(`/rfis?project_id=${pid}`) });
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<any>(null);
  const cols: Column<any>[] = [
    { key: "number", label: "No.", render: (r) => <span className="font-mono text-[12px]">{r.number}</span> },
    { key: "subject", label: "Subject" },
    { key: "raised_by", label: "Raised by", render: (r) => r.raised_by || "—" },
    { key: "assignee", label: "Assigned to", sort: (r) => r.assignee?.name ?? "", render: (r) => r.assignee?.name ?? "—" },
    { key: "due_date", label: "Due", render: (r) => <span className={r.status === "open" && r.due_date && r.due_date < new Date().toLocaleDateString("en-CA") ? "text-danger font-semibold" : ""}>{fmtDate(r.due_date)}</span> },
    { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
  ];
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button variant="primary" icon={<Plus size={14} />} onClick={() => setCreating(true)}>New RFI</Button></div>
      <ErrorBox error={error} />
      {isLoading ? <Spinner /> : <DataTable rows={data} columns={cols} onRowClick={setOpen} empty="No RFIs." />}
      {creating && <RfiCreateModal pid={pid} onClose={() => setCreating(false)} />}
      {open && <RfiModal rfi={open} pid={pid} onClose={() => setOpen(null)} />}
    </div>
  );
}

function RfiCreateModal({ pid, onClose }: { pid: number; onClose: () => void }) {
  const [f, setF] = useState({ subject: "", question: "", raised_by: "", assigned_to: null as number | null, due_date: "" });
  const save = useAct(() => post("/rfis", { project_id: pid, ...f, subject: f.subject.trim(), due_date: f.due_date || null }),
    { ok: (r) => `${r.number} created`, invalidate: [["rfis", pid]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="New RFI" footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.subject.trim() || save.isPending} onClick={() => save.mutate(undefined)}>Create</Button>
    </>}>
      <Field label="Subject"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
      <Field label="Question"><Textarea value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Raised by"><Input value={f.raised_by} onChange={(e) => setF({ ...f, raised_by: e.target.value })} placeholder="Contractor / consultant" /></Field>
        <Field label="Response due"><Input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
      </div>
      <Field label="Assigned to"><UserSelect value={f.assigned_to} onChange={(v) => setF({ ...f, assigned_to: v })} /></Field>
    </Modal>
  );
}

function RfiModal({ rfi, pid, onClose }: { rfi: any; pid: number; onClose: () => void }) {
  const [response, setResponse] = useState(rfi.response ?? "");
  const [assigned, setAssigned] = useState<number | null>(rfi.assigned_to ?? null);
  const upd = useAct((body: any) => patch(`/rfis/${rfi.id}`, body), { ok: "RFI updated", invalidate: [["rfis", pid]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title={`${rfi.number} · ${rfi.subject}`} wide footer={<>
      <Button variant="ghost" onClick={onClose}>Close</Button>
      {rfi.status !== "closed" && <Button disabled={upd.isPending} onClick={() => upd.mutate({ status: "closed", response, assigned_to: assigned })}>Close RFI</Button>}
      {rfi.status === "closed" && <Button disabled={upd.isPending} onClick={() => upd.mutate({ status: "open" })}>Reopen</Button>}
      <Button variant="primary" disabled={!response.trim() || upd.isPending} onClick={() => upd.mutate({ response, status: rfi.status === "closed" ? "closed" : "answered", assigned_to: assigned })}>Save response</Button>
    </>}>
      <KV items={[["Status", <Status value={rfi.status} />], ["Raised by", rfi.raised_by || "—"], ["Due", fmtDate(rfi.due_date)], ["Created", fmtDateTime(rfi.created_at)]]} />
      <div className="border border-line p-2 bg-surface text-[13px] whitespace-pre-wrap">{rfi.question || <span className="text-muted">No question text.</span>}</div>
      <Field label="Assigned to"><UserSelect value={assigned} onChange={setAssigned} /></Field>
      <Field label="Response"><Textarea value={response} onChange={(e) => setResponse(e.target.value)} className="min-h-[110px]" /></Field>
    </Modal>
  );
}

// ---------------------------------------------------------------- communications
export function CommunicationsTab({ p, pid }: TabProps) {
  const { has } = useAuth();
  const { data: channels = [] } = useQuery({ queryKey: ["chat-channels"], queryFn: () => get<any[]>("/chat/channels") });
  const ch = channels.find((c) => c.kind === "project" && c.project_id === pid);
  const showClient = has("clients.view") && !!p.client_id;
  return (
    <div className="grid xl:grid-cols-[1fr_380px] gap-5 items-start">
      <div className="space-y-5 min-w-0">
        {showClient ? <ClientComms p={p} /> : (
          <Panel title="Client communications">
            <p className="text-[12.5px] text-muted">{p.client_id ? "Client contact records are restricted to staff with client access. Use project notes and the project channel to record communication." : "No client is linked to this project."}</p>
          </Panel>
        )}
        <NotesPanel pid={pid} />
      </div>
      <Panel title="Project channel">
        {ch ? (
          <div className="space-y-2 text-[12.5px]">
            <div className="font-medium">{ch.name}</div>
            <div className="text-muted">{ch.member_count} members{ch.unread ? ` · ${ch.unread} unread` : ""}</div>
            {ch.last_message && <div className="border-l-2 border-line-strong pl-2"><span className="text-muted">{ch.last_message.user}:</span> {ch.last_message.body}<div className="text-[12px] text-muted">{fmtDateTime(ch.last_message.at)}</div></div>}
            <Link to={`/messenger?channel=${ch.id}`}><Button icon={<MessageSquare size={14} />}>Open in messenger</Button></Link>
          </div>
        ) : <p className="text-[12px] text-muted">You are not a member of this project's channel. Team members are added automatically.</p>}
      </Panel>
    </div>
  );
}

function ClientComms({ p }: { p: any }) {
  const { has } = useAuth();
  const { data: c, error } = useQuery({ queryKey: ["client", p.client_id], queryFn: () => get<any>(`/clients/${p.client_id}`) });
  const [f, setF] = useState({ channel: "call", summary: "", at: "" });
  const add = useAct(() => post(`/clients/${p.client_id}/interactions`, { channel: f.channel, summary: f.summary.trim(), at: localToISO(f.at) }),
    { ok: "Interaction recorded", invalidate: [["client", p.client_id]], onDone: () => setF({ channel: "call", summary: "", at: "" }) });
  return (
    <Panel title={<span>Client · <Link to={`/clients/${p.client_id}`} className="underline">{p.client_name}</Link></span>}>
      <ErrorBox error={error} />
      {c && (
        <div className="space-y-4">
          <KV items={[["Contact person", c.contact_person || "—"], ["Follow-up", fmtDate(c.follow_up_date)],
            ["Contacts", (c.contacts ?? []).map((x: any) => `${x.name}${x.role ? ` (${x.role})` : ""}`).join(", ") || "—"]]} />
          {has("clients.manage") && (
            <div className="border border-line p-2 space-y-2">
              <div className="grid grid-cols-[140px_1fr] gap-2">
                <Field label="Channel"><Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} options={["call", "email", "meeting", "site", "note"]} /></Field>
                <Field label="When (optional)"><Input type="datetime-local" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} /></Field>
              </div>
              <Field label="Summary"><Textarea value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
              <div className="flex justify-end"><Button variant="primary" disabled={!f.summary.trim() || add.isPending} onClick={() => add.mutate(undefined)}>Record interaction</Button></div>
            </div>
          )}
          <div>
            <h3 className="text-[14px] font-semibold mb-2">Interactions (all projects of this client)</h3>
            <ul className="space-y-2">
              {(c.interactions ?? []).map((i: any) => (
                <li key={i.id} className="text-[12.5px] border-l-2 border-line-strong pl-2">
                  <div className="text-[12px] text-muted"><Badge>{i.channel}</Badge> {fmtDateTime(i.at)} · {i.user}</div>
                  <p className="whitespace-pre-wrap">{i.summary}</p>
                </li>
              ))}
              {!(c.interactions ?? []).length && <li className="text-muted text-[12px]">No interactions recorded.</li>}
            </ul>
          </div>
          {(c.meetings ?? []).length > 0 && (
            <div>
              <h3 className="text-[14px] font-semibold mb-2">Client meetings</h3>
              <ul className="text-[12.5px] space-y-1">{c.meetings.map((m: any) => <li key={m.id} className="flex justify-between"><Link to={`/calendar?meeting=${m.id}`} className="hover:underline">{m.title}</Link><span className="text-muted">{fmtDateTime(m.starts_at)}</span></li>)}</ul>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- activity
export function ActivityTab({ pid }: TabProps) {
  const [limit, setLimit] = useState(100);
  const { data = [], isLoading, error } = useQuery({ queryKey: ["project-activity", pid, limit], queryFn: () => get<any[]>(`/projects/${pid}/activity?limit=${limit}`) });
  return (
    <Panel title="Project activity" pad={false}>
      <ErrorBox error={error} />
      {isLoading ? <div className="p-3"><Spinner /></div> : data.length ? (
        <table className="ds">
          <thead><tr><th className="w-40">When</th><th className="w-44">Who</th><th className="w-44">Action</th><th>Summary</th></tr></thead>
          <tbody>
            {data.map((a) => (
              <tr key={a.id}><td className="whitespace-nowrap text-muted">{fmtDateTime(a.at)}</td><td>{a.user || "System"}</td>
                <td><span className="font-mono text-[12.5px]">{a.action}</span></td><td className="text-[12.5px]">{a.summary}</td></tr>
            ))}
          </tbody>
        </table>
      ) : <div className="p-3 text-muted text-[12px]">No activity recorded for this project yet.</div>}
      {data.length >= limit && limit < 500 && <div className="p-2 border-t border-line"><Button size="sm" onClick={() => setLimit(500)}>Load more</Button></div>}
    </Panel>
  );
}
