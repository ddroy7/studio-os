import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { get, post, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import {
  Badge, Button, Checkbox, DataTable, Empty, ErrorBox, Field, Input, Modal, Page, PageHeader, Panel, Select, Spinner, Status,
  Tabs, Textarea, fmtDate, fmtDateTime, todayISO,
} from "../components/ui";
import { DecideModal, useAct, useNewParam } from "./admin/shared";

type Tab = "mine" | "approvals" | "all" | "policies";
const INV = ["leave", "leave-balance", "approvals", "dashboard-me"];

export default function Leave() {
  const { has } = useAuth();
  const [tab, setTab] = useState<Tab>("mine");
  const [open, setOpen] = useNewParam();
  const tabs: { key: Tab; label: string }[] = [{ key: "mine", label: "My leave" }];
  if (has("leave.approve")) tabs.push({ key: "approvals", label: "Approvals" }, { key: "all", label: "All requests" });
  if (has("settings.manage")) tabs.push({ key: "policies", label: "Policies" });
  return (
    <>
      <PageHeader title="Leave" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={() => setOpen(true)}>Request leave</Button>} />
      {tabs.length > 1 && <div className="px-6"><Tabs tabs={tabs} value={tab} onChange={setTab} /></div>}
      <Page>
        {tab === "mine" && <Mine />}
        {tab === "approvals" && <Requests scope="approvals" />}
        {tab === "all" && <Requests scope="all" />}
        {tab === "policies" && <Policies />}
      </Page>
      <RequestModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}

const usePolicies = () => useQuery({ queryKey: ["leave-policies"], queryFn: () => get<any[]>("/leave/policies") });

function Mine() {
  const bal = useQuery({ queryKey: ["leave-balance", "me"], queryFn: () => get<any[]>("/leave/balance") });
  const q = useQuery({ queryKey: ["leave", "mine"], queryFn: () => get<any[]>("/leave?scope=mine") });
  const cancel = useAct((id: number) => post(`/leave/${id}/cancel`), { ok: "Leave cancelled", invalidate: INV });
  return (
    <div className="space-y-5">
      {bal.isLoading ? <Spinner /> : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {(bal.data ?? []).map((b) => (
            <div key={b.policy_id} className="border border-line p-3">
              <div className="text-[13px] font-medium text-muted">{b.category}</div>
              <div className="text-[22px] font-semibold num leading-tight">{b.remaining ?? "—"}</div>
              <div className="text-[12.5px] text-muted num">
                {b.entitlement ? `of ${b.entitlement} days` : "Entitlement not configured"} · used {b.used} · pending {b.pending}
              </div>
            </div>
          ))}
        </div>
      )}
      <Panel title="My requests" pad={false}>
        <ErrorBox error={q.error} />
        {q.isLoading ? <div className="p-3"><Spinner /></div> : <DataTable rows={q.data ?? []} filter={false} empty="You have no leave requests." columns={[
          { key: "category", label: "Category" },
          { key: "start_date", label: "From", render: (r: any) => fmtDate(r.start_date) },
          { key: "end_date", label: "To", render: (r: any) => fmtDate(r.end_date) },
          { key: "days", label: "Working days", className: "num" },
          { key: "reason", label: "Reason" },
          { key: "status", label: "Status", render: (r: any) => <Status value={r.status} /> },
          { key: "decision", label: "Decision", render: (r: any) => r.decided_by_name
            ? <span className="text-[12px]">{r.decided_by_name}{r.decision_note && <span className="text-muted"> — {r.decision_note}</span>}</span> : "—" },
          { key: "act", label: "", render: (r: any) => ["pending", "approved"].includes(r.status) && r.end_date >= todayISO() &&
            <Button size="sm" variant="ghost" onClick={() => confirm("Cancel this leave request?") && cancel.mutate(r.id)}>Cancel</Button> },
        ]} />}
      </Panel>
    </div>
  );
}

function RequestModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pol = usePolicies();
  const [f, setF] = useState({ policy_id: "", start_date: todayISO(), end_date: todayISO(), reason: "" });
  const send = useAct(() => post("/leave", { ...f, policy_id: Number(f.policy_id) }), {
    ok: (r: any) => r.status === "approved" ? `Leave recorded (${r.days} day(s))` : `Leave requested (${r.days} working day(s))`,
    invalidate: INV, onDone: () => { setF({ ...f, reason: "" }); onClose(); },
  });
  const active = (pol.data ?? []).filter((p) => p.active);
  return (
    <Modal open={open} onClose={onClose} title="Request leave" footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.policy_id || !f.start_date || !f.end_date || f.end_date < f.start_date || send.isPending}
        onClick={() => send.mutate()}>Submit request</Button></>}>
      <Field label="Category">
        <Select value={f.policy_id} onChange={(e) => setF({ ...f, policy_id: e.target.value })} placeholder="Select…"
          options={active.map((p) => ({ value: p.id, label: p.category }))} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From"><Input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value, end_date: e.target.value > f.end_date ? e.target.value : f.end_date })} /></Field>
        <Field label="To"><Input type="date" value={f.end_date} min={f.start_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></Field>
      </div>
      <Field label="Reason"><Textarea value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      <p className="text-[12.5px] text-muted">Weekly holidays and public holidays are excluded from the day count automatically.</p>
    </Modal>
  );
}

function Requests({ scope }: { scope: "approvals" | "all" }) {
  const { me } = useAuth();
  const [status, setStatus] = useState(scope === "approvals" ? "pending" : "");
  const [dec, setDec] = useState<{ id: number; approve: boolean; who: string } | null>(null);
  const q = useQuery({ queryKey: ["leave", "all", status], queryFn: () => get<any[]>(`/leave${qs({ scope: "all", status })}`) });
  const decide = useAct((a: { id: number; approve: boolean; note: string }) => post(`/leave/${a.id}/decide`, { approve: a.approve, note: a.note }),
    { ok: "Decision recorded", invalidate: INV, onDone: () => setDec(null) });
  const rows = scope === "approvals" ? (q.data ?? []).filter((r) => r.user_id !== me?.user.id) : q.data ?? [];
  return (
    <Panel title={scope === "approvals" ? "Pending leave requests" : "All leave requests"} pad={false}
      actions={scope === "all" && <Select aria-label="Status filter" className="!h-7 w-36" value={status} onChange={(e) => setStatus(e.target.value)}
        options={["pending", "approved", "rejected", "cancelled"]} placeholder="All statuses" />}>
      {q.isLoading ? <div className="p-3"><Spinner /></div> : <DataTable rows={rows} empty={scope === "approvals" ? "Nothing awaiting your decision." : "No requests."} columns={[
        { key: "user", label: "Person", sort: (r: any) => r.user?.name ?? "", render: (r: any) => r.user?.name ?? "—" },
        { key: "category", label: "Category" },
        { key: "start_date", label: "From", render: (r: any) => fmtDate(r.start_date) },
        { key: "end_date", label: "To", render: (r: any) => fmtDate(r.end_date) },
        { key: "days", label: "Days", className: "num" },
        { key: "reason", label: "Reason" },
        { key: "created_at", label: "Requested", render: (r: any) => fmtDateTime(r.created_at) },
        { key: "status", label: "Status", render: (r: any) => <Status value={r.status} /> },
        { key: "act", label: "", render: (r: any) => r.status === "pending" && r.user_id !== me?.user.id && (
          <span className="flex gap-1">
            <Button size="sm" onClick={() => setDec({ id: r.id, approve: true, who: r.user?.name })}>Approve</Button>
            <Button size="sm" variant="danger" onClick={() => setDec({ id: r.id, approve: false, who: r.user?.name })}>Reject</Button>
          </span>) },
      ]} />}
      {dec && <DecideModal open onClose={() => setDec(null)} approve={dec.approve} busy={decide.isPending} requireNote={!dec.approve}
        title={`${dec.approve ? "Approve" : "Reject"} leave — ${dec.who}`} onSubmit={(note) => decide.mutate({ id: dec.id, approve: dec.approve, note })} />}
    </Panel>
  );
}

function Policies() {
  const pol = usePolicies();
  const [edit, setEdit] = useState<any>(null);
  const save = useAct((b: any) => post("/leave/policies", b), { ok: "Policy saved", invalidate: ["leave-policies", "leave-balance"], onDone: () => setEdit(null) });
  return (
    <div className="space-y-4">
      <div className="border border-warn p-3 text-[12.5px]">
        Leave categories and day counts are <b>configurable placeholders</b>, not legal values. Set them according to your office policy
        and applicable labour law; nothing here constitutes legal advice.
      </div>
      <Panel title="Leave policies" pad={false} actions={<Button size="sm" icon={<Plus size={13} />}
        onClick={() => setEdit({ category: "", annual_days: 0, requires_approval: true, active: true, notes: "", isNew: true })}>Add category</Button>}>
        {pol.isLoading ? <div className="p-3"><Spinner /></div> : (pol.data ?? []).length === 0 ? <div className="p-3"><Empty /></div> : (
          <table className="ds">
            <thead><tr><th>Category</th><th className="text-right">Days / year</th><th>Approval</th><th>Active</th><th>Notes</th><th /></tr></thead>
            <tbody>{(pol.data ?? []).map((p) => (
              <tr key={p.id}><td>{p.category}</td><td className="num text-right">{p.annual_days || "—"}</td>
                <td>{p.requires_approval ? "Required" : "Automatic"}</td><td>{p.active ? <Badge tone="ok">Active</Badge> : <Badge>Inactive</Badge>}</td>
                <td className="text-muted">{p.notes}</td>
                <td className="text-right"><Button size="sm" variant="ghost" icon={<Pencil size={13} />} aria-label={`Edit ${p.category}`} onClick={() => setEdit(p)} /></td></tr>))}</tbody>
          </table>
        )}
      </Panel>
      {edit && <PolicyModal p={edit} onClose={() => setEdit(null)} busy={save.isPending} onSave={(b) => save.mutate(b)} />}
    </div>
  );
}

function PolicyModal({ p, onClose, onSave, busy }: { p: any; onClose: () => void; onSave: (b: any) => void; busy: boolean }) {
  const [f, setF] = useState({ category: p.category, annual_days: String(p.annual_days ?? 0), requires_approval: !!p.requires_approval,
    active: !!p.active, notes: p.notes ?? "" });
  return (
    <Modal open onClose={onClose} title={p.isNew ? "New leave category" : `Edit ${p.category}`} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.category.trim() || busy} onClick={() => onSave({ ...f, category: f.category.trim(), annual_days: Number(f.annual_days) || 0 })}>Save</Button></>}>
      <Field label="Category" hint={p.isNew ? undefined : "Category name identifies the policy and cannot be renamed here"}>
        <Input value={f.category} disabled={!p.isNew} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
      <Field label="Days per year" hint="0 = not configured / unlimited"><Input type="number" min={0} step="0.5" value={f.annual_days} onChange={(e) => setF({ ...f, annual_days: e.target.value })} /></Field>
      <div className="flex gap-6">
        <Checkbox label="Requires approval" checked={f.requires_approval} onChange={(v) => setF({ ...f, requires_approval: v })} />
        <Checkbox label="Active" checked={f.active} onChange={(v) => setF({ ...f, active: v })} />
      </div>
      <Field label="Notes"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </Modal>
  );
}
