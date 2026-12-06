import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { get, patch, post } from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import {
  Badge, Button, Checkbox, Field, Input, KV, Modal, Panel, Progress, Select, Status, Textarea, fmtDate, fmtDateTime, fmtMoney,
  titleCase, todayISO,
} from "../../components/ui";
import { AlertTriangle } from "lucide-react";
import { UserSelect } from "../../components/pickers";
import { useAct, useMetaLists } from "./shared";

export type TabProps = { p: any; pid: number };

export function useProjectTasks(pid: number) {
  return useQuery({ queryKey: ["tasks", "project-all", pid], queryFn: () => get<any[]>(`/tasks?project_id=${pid}`) });
}

export function OverviewTab({ p, pid }: TabProps) {
  const { has, me } = useAuth();
  const [editing, setEditing] = useState(false);
  const { data: tasks = [] } = useProjectTasks(pid);
  const inv = [["project", pid]];
  const phaseUpd = useAct(({ id, body }: { id: number; body: any }) => patch(`/projects/${pid}/phases/${id}`, body), { ok: "Phase updated", invalidate: inv });
  const phaseApprove = useAct((id: number) => post(`/projects/${pid}/phases/${id}/approve`), { ok: "Phase approved", invalidate: inv });
  const [newPhase, setNewPhase] = useState("");
  const addPhase = useAct(() => post(`/projects/${pid}/phases`, { name: newPhase.trim() }), { ok: "Phase added", invalidate: inv, onDone: () => setNewPhase("") });
  const [ms, setMs] = useState({ title: "", due_date: "", kind: "milestone" });
  const addMs = useAct(() => post(`/projects/${pid}/milestones`, { title: ms.title.trim(), due_date: ms.due_date || null, kind: ms.kind }),
    { ok: "Milestone added", invalidate: [...inv, ["calendar"]], onDone: () => setMs({ title: "", due_date: "", kind: "milestone" }) });
  const toggleMs = useAct((m: any) => patch(`/projects/${pid}/milestones/${m.id}`, { title: m.title, done: !m.done }), { invalidate: inv });

  const phaseProgress = (ph: any) => {
    const ts = tasks.filter((t) => t.phase_id === ph.id && t.status !== "cancelled");
    if (ts.length) return { pct: Math.round((100 * ts.filter((t) => ["approved", "completed"].includes(t.status)).length) / ts.length), label: `${ts.length} tasks` };
    return { pct: ph.status === "completed" || ph.status === "skipped" ? 100 : ph.status === "active" ? 50 : 0, label: "by status" };
  };
  const showFinance = has("finance.view") && "fee" in p;

  return (
    <div className="grid xl:grid-cols-[1fr_380px] gap-5 items-start">
      <div className="space-y-5 min-w-0">
        <Panel title="Project" actions={p.can_manage && <Button size="sm" onClick={() => setEditing(true)}>Edit</Button>}>
          <div className="grid md:grid-cols-2 gap-x-6 gap-y-1.5">
            <KV items={[
              ["Code", <span className="font-mono">{p.code}</span>],
              ["Client", p.client_id && has("clients.view") ? <Link to={`/clients/${p.client_id}`} className="underline">{p.client_name}</Link> : p.client_name || "—"],
              ["Type", titleCase(p.project_type)],
              ["Location", p.location || "—"],
              ["Address", p.address || "—"],
              ["Manager", p.manager?.name ?? "—"],
              ["Priority", titleCase(p.priority)],
              ["Aliases", (p.aliases ?? []).join(", ") || "—"],
            ]} />
            <KV items={[
              ["Start", fmtDate(p.start_date)],
              ["Target", fmtDate(p.target_date)],
              ["Completed", fmtDate(p.completion_date)],
              ["Current phase", p.current_phase || "—"],
              ["Site area", p.site_area || "—"],
              ["Built-up area", p.built_up_area || "—"],
              ["Open tasks", <span className="num">{p.open_tasks}{p.overdue_tasks ? <span className="text-danger"> ({p.overdue_tasks} overdue)</span> : null}</span>],
              ["Tags", (p.tags ?? []).join(", ") || "—"],
            ]} />
          </div>
          {p.description && <p className="mt-3 text-[13px] whitespace-pre-wrap border-t border-line pt-3">{p.description}</p>}
          {(p.scope || p.design_services || p.construction_services) && (
            <div className="mt-3 border-t border-line pt-3"><KV items={[["Scope", p.scope || "—"], ["Design services", p.design_services || "—"], ["Construction services", p.construction_services || "—"]]} /></div>
          )}
          {p.source && <div className="mt-3 text-[12.5px] text-muted border-t border-line pt-2">Source: {p.source}</div>}
        </Panel>

        <Panel title="Phases" pad={false}>
          <table className="ds">
            <thead><tr><th className="w-8">#</th><th>Phase</th><th>Status</th><th className="w-44">Progress</th><th>Dates</th><th>Approval</th></tr></thead>
            <tbody>
              {(p.phases ?? []).map((ph: any, i: number) => {
                const pr = phaseProgress(ph);
                return (
                  <tr key={ph.id}>
                    <td className="num text-muted">{i + 1}</td>
                    <td className={ph.name === p.current_phase ? "font-semibold" : ""}>{ph.name}</td>
                    <td>
                      {p.can_manage ? (
                        <Select aria-label={`Status of ${ph.name}`} value={ph.status} className="!h-8 !w-32"
                          onChange={(e) => phaseUpd.mutate({ id: ph.id, body: { status: e.target.value } })}
                          options={["pending", "active", "completed", "skipped"]} />
                      ) : <Status value={ph.status} />}
                    </td>
                    <td><div className="flex items-center gap-1.5"><Progress value={pr.pct} /><span className="text-[12px] text-muted num whitespace-nowrap" title={pr.label}>{pr.pct}%</span></div></td>
                    <td className="text-[12px] text-muted whitespace-nowrap">{ph.start_date || ph.end_date ? `${fmtDate(ph.start_date)} – ${fmtDate(ph.end_date)}` : "—"}</td>
                    <td>
                      {ph.approved_at ? <Badge tone="ok">Approved {fmtDate(ph.approved_at)}</Badge>
                        : ph.requires_approval ? (p.can_approve
                          ? <Button size="sm" disabled={phaseApprove.isPending} onClick={() => phaseApprove.mutate(ph.id)}>Approve</Button>
                          : <Badge tone="warn">Needs approval</Badge>)
                          : <span className="text-muted">Not required</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!(p.phases ?? []).length && <div className="p-3 text-muted text-[12px]">No phases defined.</div>}
          {p.can_manage && (
            <div className="p-2 border-t border-line flex gap-2">
              <Input placeholder="New phase name…" value={newPhase} onChange={(e) => setNewPhase(e.target.value)} aria-label="New phase name" className="max-w-xs" />
              <Button disabled={!newPhase.trim() || addPhase.isPending} onClick={() => addPhase.mutate(undefined)}>Add phase</Button>
            </div>
          )}
        </Panel>

        {showFinance && <FinancePanel p={p} pid={pid} />}
      </div>

      <div className="space-y-5">
        <Panel title="Milestones & submissions">
          <ul className="space-y-1.5">
            {(p.milestones ?? []).map((m: any) => (
              <li key={m.id} className="flex items-center gap-2 text-[12.5px]">
                {p.can_manage ? <Checkbox label="" checked={!!m.done} onChange={() => toggleMs.mutate(m)} /> : null}
                <span className={m.done ? "line-through text-muted flex-1" : "flex-1"}>{m.title}</span>
                {m.kind !== "milestone" && <Badge>{m.kind}</Badge>}
                <span className="num text-muted whitespace-nowrap">{fmtDate(m.due_date)}</span>
              </li>
            ))}
            {!(p.milestones ?? []).length && <li className="text-muted text-[12px]">No milestones.</li>}
          </ul>
          {p.can_manage && (
            <div className="mt-3 border-t border-line pt-2 space-y-2">
              <Input placeholder="Milestone title…" value={ms.title} onChange={(e) => setMs({ ...ms, title: e.target.value })} aria-label="Milestone title" />
              <div className="flex gap-2">
                <Input type="date" value={ms.due_date} onChange={(e) => setMs({ ...ms, due_date: e.target.value })} aria-label="Milestone due date" />
                <Select value={ms.kind} onChange={(e) => setMs({ ...ms, kind: e.target.value })} options={["milestone", "submission", "deadline"]} aria-label="Milestone kind" />
                <Button disabled={!ms.title.trim() || addMs.isPending} onClick={() => addMs.mutate(undefined)}>Add</Button>
              </div>
            </div>
          )}
        </Panel>
        <Panel title="Upcoming deadlines">
          <ul className="space-y-1 text-[12.5px]">
            {(p.upcoming ?? []).map((t: any) => (
              <li key={t.id} className="flex justify-between gap-2"><Link to={`/tasks/${t.id}`} className="hover:underline truncate">{t.title}</Link>
                {t.deadline && t.deadline < todayISO()
                  ? <span className="num text-danger whitespace-nowrap inline-flex items-center gap-1"><AlertTriangle size={12} aria-hidden />{fmtDate(t.deadline)}<span className="sr-only"> (overdue)</span></span>
                  : <span className="num text-muted whitespace-nowrap">{fmtDate(t.deadline)}</span>}</li>
            ))}
            {!(p.upcoming ?? []).length && <li className="text-muted text-[12px]">No open deadlines.</li>}
          </ul>
        </Panel>
        <Panel title="Consultants">
          <ul className="space-y-1 text-[12.5px]">
            {(p.consultants ?? []).map((c: any) => (
              <li key={c.id} className="flex justify-between gap-2"><Link to={`/consultants/${c.id}`} className="hover:underline">{c.name}</Link><span className="text-muted">{c.role || titleCase(c.category)}</span></li>
            ))}
            {!(p.consultants ?? []).length && <li className="text-muted text-[12px]">No consultants linked.</li>}
          </ul>
        </Panel>
        <NotesPanel pid={pid} meName={me?.employee?.full_name} />
      </div>
      {editing && <EditProjectModal p={p} pid={pid} onClose={() => setEditing(false)} />}
    </div>
  );
}

export function NotesPanel({ pid }: { pid: number; meName?: string }) {
  const { data = [] } = useQuery({ queryKey: ["project-notes", pid], queryFn: () => get<any[]>(`/projects/${pid}/notes`) });
  const [body, setBody] = useState("");
  const add = useAct(() => post(`/projects/${pid}/notes`, { body: body.trim() }), { ok: "Note added", invalidate: [["project-notes", pid], ["project-activity", pid]], onDone: () => setBody("") });
  return (
    <Panel title="Project notes">
      <Field label="Add note"><Textarea value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <div className="flex justify-end mt-2"><Button disabled={!body.trim() || add.isPending} onClick={() => add.mutate(undefined)}>Save note</Button></div>
      <ul className="mt-3 space-y-2.5">
        {data.map((n) => (
          <li key={n.id} className="text-[12.5px] border-l-2 border-line-strong pl-2">
            <div className="text-[12px] text-muted">{n.user?.name} · {fmtDateTime(n.created_at)}</div>
            <p className="whitespace-pre-wrap">{n.body}</p>
          </li>
        ))}
        {!data.length && <li className="text-muted text-[12px]">No notes yet.</li>}
      </ul>
    </Panel>
  );
}

function FinancePanel({ p, pid }: TabProps) {
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ fee: p.fee ?? "", contract_value: p.contract_value ?? "", estimated_construction_cost: p.estimated_construction_cost ?? "", financial_notes: p.financial_notes ?? "" });
  const num = (v: any) => (v === "" || v == null ? null : Number(v));
  const save = useAct(() => patch(`/projects/${pid}`, { fee: num(f.fee), contract_value: num(f.contract_value),
    estimated_construction_cost: num(f.estimated_construction_cost), financial_notes: f.financial_notes }),
    { ok: "Finance saved", invalidate: [["project", pid]], onDone: () => setEdit(false) });
  return (
    <Panel title="Finance (restricted)" actions={p.can_manage && <Button size="sm" onClick={() => setEdit(!edit)}>{edit ? "Cancel" : "Edit"}</Button>}>
      {edit ? (
        <div className="grid grid-cols-3 gap-3">
          <Field label="Fee"><Input type="number" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} /></Field>
          <Field label="Contract value"><Input type="number" value={f.contract_value} onChange={(e) => setF({ ...f, contract_value: e.target.value })} /></Field>
          <Field label="Est. construction cost"><Input type="number" value={f.estimated_construction_cost} onChange={(e) => setF({ ...f, estimated_construction_cost: e.target.value })} /></Field>
          <Field label="Financial notes" className="col-span-3"><Textarea value={f.financial_notes} onChange={(e) => setF({ ...f, financial_notes: e.target.value })} /></Field>
          <div className="col-span-3 flex justify-end"><Button variant="primary" disabled={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
        </div>
      ) : (
        <>
          <KV items={[["Fee", fmtMoney(p.fee)], ["Contract value", fmtMoney(p.contract_value)],
            ["Est. construction cost", fmtMoney(p.estimated_construction_cost)], ["Notes", p.financial_notes || "—"]]} />
          {(p.payment_milestones ?? []).length > 0 && (
            <table className="ds mt-3"><thead><tr><th>Payment milestone</th><th>Amount</th><th>Due</th><th>Status</th></tr></thead><tbody>
              {p.payment_milestones.map((m: any, i: number) => (
                <tr key={i}><td>{m.title ?? m.name ?? "—"}</td><td className="num">{fmtMoney(m.amount)}</td><td>{fmtDate(m.due_date ?? m.due)}</td><td>{m.status ? titleCase(m.status) : m.paid ? "Paid" : "—"}</td></tr>
              ))}
            </tbody></table>
          )}
          {(p.expenses ?? []).length > 0 && (
            <table className="ds mt-3"><thead><tr><th>Expense</th><th>Amount</th><th>Date</th></tr></thead><tbody>
              {p.expenses.map((x: any, i: number) => <tr key={i}><td>{x.title ?? x.description ?? "—"}</td><td className="num">{fmtMoney(x.amount)}</td><td>{fmtDate(x.date)}</td></tr>)}
            </tbody></table>
          )}
        </>
      )}
    </Panel>
  );
}

function EditProjectModal({ p, pid, onClose }: TabProps & { onClose: () => void }) {
  const { has } = useAuth();
  const { projectTypes, projectStatuses } = useMetaLists();
  const { data: clients = [] } = useQuery({ queryKey: ["clients-brief"], queryFn: () => get<any[]>("/clients-brief"), enabled: has("clients.view") || has("projects.create") });
  const [f, setF] = useState({
    name: p.name ?? "", project_type: p.project_type, status: p.status, priority: p.priority ?? "normal", progress: p.progress ?? 0,
    client_id: p.client_id ?? "", manager_id: p.manager_id ?? null, location: p.location ?? "", address: p.address ?? "",
    start_date: p.start_date ?? "", target_date: p.target_date ?? "", current_phase: p.current_phase ?? "",
    site_area: p.site_area ?? "", built_up_area: p.built_up_area ?? "", description: p.description ?? "", scope: p.scope ?? "",
    aliases: (p.aliases ?? []).join(", "),
  });
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const save = useAct(() => {
    const body: any = { ...f, client_id: f.client_id ? Number(f.client_id) : null, progress: Number(f.progress),
      start_date: f.start_date || null, target_date: f.target_date || null,
      aliases: f.aliases.split(",").map((a: string) => a.trim()).filter(Boolean) };
    if (!has("projects.manage_all") || body.manager_id === p.manager_id) delete body.manager_id;
    return patch(`/projects/${pid}`, body);
  }, { ok: "Project saved", invalidate: [["project", pid], ["projects"], ["projects-brief"]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Edit project" wide footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.name.trim() || save.isPending} onClick={() => save.mutate(undefined)}>Save</Button>
    </>}>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Name" className="col-span-2"><Input value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Type"><Select value={f.project_type} onChange={(e) => set("project_type", e.target.value)} options={projectTypes} /></Field>
        <Field label="Status"><Select value={f.status} onChange={(e) => set("status", e.target.value)} options={projectStatuses} /></Field>
        <Field label="Priority"><Select value={f.priority} onChange={(e) => set("priority", e.target.value)} options={["low", "normal", "high", "urgent"]} /></Field>
        <Field label="Progress %"><Input type="number" min={0} max={100} value={f.progress} onChange={(e) => set("progress", e.target.value)} /></Field>
        <Field label="Client"><Select value={f.client_id} onChange={(e) => set("client_id", e.target.value)} options={clients.map((c) => ({ value: c.id, label: c.name }))} placeholder="No client" /></Field>
        <Field label="Manager" hint={has("projects.manage_all") ? undefined : "Only administrators change the manager."} className="col-span-2">
          {has("projects.manage_all") ? <UserSelect value={f.manager_id} onChange={(v) => set("manager_id", v)} /> : <Input value={p.manager?.name ?? "—"} disabled />}
        </Field>
        <Field label="Start"><Input type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} /></Field>
        <Field label="Target"><Input type="date" value={f.target_date} onChange={(e) => set("target_date", e.target.value)} /></Field>
        <Field label="Current phase"><Select value={f.current_phase} onChange={(e) => set("current_phase", e.target.value)} options={(p.phases ?? []).map((ph: any) => ({ value: ph.name, label: ph.name }))} placeholder="—" /></Field>
        <Field label="Location"><Input value={f.location} onChange={(e) => set("location", e.target.value)} /></Field>
        <Field label="Site area"><Input value={f.site_area} onChange={(e) => set("site_area", e.target.value)} /></Field>
        <Field label="Built-up area"><Input value={f.built_up_area} onChange={(e) => set("built_up_area", e.target.value)} /></Field>
      </div>
      <Field label="Address"><Input value={f.address} onChange={(e) => set("address", e.target.value)} /></Field>
      <Field label="Aliases (comma separated)"><Input value={f.aliases} onChange={(e) => set("aliases", e.target.value)} /></Field>
      <Field label="Scope"><Textarea value={f.scope} onChange={(e) => set("scope", e.target.value)} /></Field>
      <Field label="Description"><Textarea value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
    </Modal>
  );
}
