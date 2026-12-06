import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Download, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { download, get, patch, post, qs, upload } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import {
  Avatar, Badge, Button, DataTable, Empty, ErrorBox, Field, Input, KV, Modal, Page, PageHeader, Panel, Spinner, Status,
  Tabs, fmtDate, fmtDateTime, fmtMoney, fmtSize, fmtTime, titleCase, todayISO,
} from "../components/ui";
import { EmployeeFormModal } from "./admin/EmployeeForm";
import { hoursBetween, monthLabel, shiftMonth, useAct } from "./admin/shared";

type Tab = "overview" | "work" | "attendance" | "leave" | "hr" | "salary" | "documents" | "checklists";

export default function EmployeeDetail() {
  const { id } = useParams();
  const { has, me } = useAuth();
  const [tab, setTab] = useState<Tab>("overview");
  const [edit, setEdit] = useState(false);
  const q = useQuery({ queryKey: ["employee", id], queryFn: () => get<any>(`/employees/${id}`) });
  if (q.isLoading) return <Page><Spinner /></Page>;
  if (q.error || !q.data) return <Page><ErrorBox error={q.error ?? "Not found"} /></Page>;
  const e = q.data;
  const isSelf = !!e.user_id && e.user_id === me?.user.id;
  const privateReturned = "personal_phone" in e;
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "overview", label: "Overview" },
    { key: "work", label: "Work", count: e.projects?.length },
  ];
  if (e.user_id && (isSelf || has("attendance.view_all"))) tabs.push({ key: "attendance", label: "Attendance" });
  if (e.user_id && (isSelf || has("leave.approve"))) tabs.push({ key: "leave", label: "Leave" });
  if (privateReturned && (has("hr.view_private") || isSelf)) tabs.push({ key: "hr", label: "HR private" });
  if (has("salary.view") && e.salary) tabs.push({ key: "salary", label: "Salary", count: e.salary.length });
  if (e.documents) tabs.push({ key: "documents", label: "Documents", count: e.documents.length });
  tabs.push({ key: "checklists", label: "On/offboarding" });

  return (
    <>
      <PageHeader crumbs={[{ label: "Employees", to: "/employees" }, { label: e.full_name }]}
        title={<span className="flex items-center gap-2"><Avatar name={e.full_name} size={28} />{e.full_name}</span>}
        subtitle={<span className="flex gap-2 items-center">{e.designation || "—"} · {e.department || "No department"} · <span className="num">{e.employee_code}</span> <Status value={e.status} /></span>}
        actions={e.can_edit && <Button icon={<Pencil size={13} />} onClick={() => setEdit(true)}>Edit</Button>} />
      <div className="px-6"><Tabs tabs={tabs} value={tab} onChange={setTab} /></div>
      <Page>
        {tab === "overview" && <Overview e={e} />}
        {tab === "work" && <Work e={e} />}
        {tab === "attendance" && <AttendanceTab userId={e.user_id} />}
        {tab === "leave" && <LeaveTab userId={e.user_id} isSelf={isSelf} />}
        {tab === "hr" && <Panel title="Restricted HR information">
          <p className="text-[11.5px] text-muted mb-3">Visible only to HR-authorised staff and the employee themself.</p>
          <KV items={[
            ["Personal phone", e.personal_phone || "—"], ["Personal email", e.personal_email || "—"],
            ["Address", <span className="whitespace-pre-wrap">{e.address || "—"}</span>],
            ["Emergency contact", <span className="whitespace-pre-wrap">{e.emergency_contact || "—"}</span>],
            ...("hr_notes" in e ? [["HR notes", <span className="whitespace-pre-wrap">{e.hr_notes || "—"}</span>] as [string, any]] : []),
          ]} />
        </Panel>}
        {tab === "salary" && <SalaryTab e={e} />}
        {tab === "documents" && <DocumentsTab e={e} />}
        {tab === "checklists" && <Checklists e={e} />}
      </Page>
      <EmployeeFormModal open={edit} onClose={() => setEdit(false)} employee={e} />
    </>
  );
}

function Overview({ e }: { e: any }) {
  return (
    <div className="grid lg:grid-cols-2 gap-5">
      <Panel title="Profile">
        <KV items={[
          ["Full name", e.full_name], ["Preferred name", e.preferred_name || "—"], ["Designation", e.designation || "—"],
          ["Department", e.department || "—"], ["Employment type", titleCase(e.employment_type)], ["Joining date", fmtDate(e.joining_date)],
          ["Reporting manager", e.reporting_manager_id ? <Link className="hover:underline" to={`/employees/${e.reporting_manager_id}`}>{e.reporting_manager || "—"}</Link> : "—"],
          ["Weekly capacity", `${e.weekly_capacity_hours ?? 40} h (planning)`],
        ]} />
      </Panel>
      <Panel title="Work contact">
        <KV items={[
          ["Work email", e.work_email ? <a className="hover:underline" href={`mailto:${e.work_email}`}>{e.work_email}</a> : "—"],
          ["Work phone", e.phone || "—"],
          ["Login", e.user ? <span>{e.user.username} · {e.user.role_name}{!e.user.active && <Badge tone="danger">inactive</Badge>}</span> : "No login account"],
          ["Skills", (e.skills ?? []).length ? <span className="flex flex-wrap gap-1">{e.skills.map((s: string) => <Badge key={s}>{s}</Badge>)}</span> : "—"],
          ["Software", (e.software ?? []).length ? <span className="flex flex-wrap gap-1">{e.software.map((s: string) => <Badge key={s}>{s}</Badge>)}</span> : "—"],
        ]} />
      </Panel>
    </div>
  );
}

function Work({ e }: { e: any }) {
  const { has } = useAuth();
  const tasks = useQuery({
    queryKey: ["employee-tasks", e.user_id],
    queryFn: () => get<any[]>(`/tasks${qs({ assignee_id: e.user_id, include_closed: "false" })}`),
    enabled: !!e.user_id,
  });
  const wl = useQuery({
    queryKey: ["workload", e.user_id],
    queryFn: () => get<any[]>(`/dashboard/workload${qs({ user_id: e.user_id })}`),
    enabled: !!e.user_id && has("reports.view"),
  });
  const w = wl.data?.[0];
  const taskRows = (tasks.data as any)?.items ?? tasks.data ?? [];
  return (
    <div className="space-y-5">
      {w && (
        <Panel title="Workload (next 14 days — planning only)">
          <KV items={[
            ["Active tasks", w.active_tasks], ["Est. remaining hours", `${w.estimated_remaining_hours} h`],
            ["Capacity", `${w.capacity_hours} h`], ["Load", w.load_pct != null ? `${w.load_pct}%` : "—"],
            ["Upcoming deadlines", w.upcoming_deadlines], ["Overdue", w.overdue],
          ]} />
        </Panel>
      )}
      <Panel title="Projects" pad={false}>
        {(e.projects ?? []).length === 0 ? <div className="p-3"><Empty>No visible project memberships.</Empty></div> : (
          <table className="ds">
            <thead><tr><th>Code</th><th>Project</th><th>Role</th><th>Status</th></tr></thead>
            <tbody>{e.projects.map((p: any) => (
              <tr key={p.id}><td className="num"><Link className="hover:underline" to={`/projects/${p.id}`}>{p.code}</Link></td>
                <td>{p.name}</td><td>{titleCase(p.role)}</td><td><Status value={p.status} /></td></tr>))}</tbody>
          </table>
        )}
      </Panel>
      <Panel title="Open tasks" pad={false}>
        {!e.user_id ? <div className="p-3"><Empty>No login account — tasks cannot be assigned.</Empty></div>
          : tasks.isLoading ? <div className="p-3"><Spinner /></div>
          : <DataTable rows={Array.isArray(taskRows) ? taskRows : []} onRowClick={undefined} empty="No open tasks visible to you." columns={[
            { key: "title", label: "Task", render: (t: any) => <Link className="hover:underline" to={`/tasks/${t.id}`}>{t.title}</Link> },
            { key: "project", label: "Project", render: (t: any) => t.project_code ?? t.project?.code ?? "—" },
            { key: "status", label: "Status", render: (t: any) => <Status value={t.status} /> },
            { key: "deadline", label: "Deadline", render: (t: any) => fmtDate(t.deadline) },
          ]} />}
      </Panel>
    </div>
  );
}

function AttendanceTab({ userId }: { userId: number }) {
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const q = useQuery({ queryKey: ["attendance", month, userId], queryFn: () => get<any>(`/attendance${qs({ month, user_id: userId })}`) });
  return (
    <Panel title={monthLabel(month)} actions={<>
      <Button size="sm" onClick={() => setMonth(shiftMonth(month, -1))}>‹ Prev</Button>
      <Button size="sm" onClick={() => setMonth(shiftMonth(month, 1))}>Next ›</Button></>}>
      {q.isLoading ? <Spinner /> : <DataTable rows={q.data?.records ?? []} filter={false} empty="No attendance recorded this month." columns={[
        { key: "work_date", label: "Date", render: (r: any) => fmtDate(r.work_date) },
        { key: "mode", label: "Mode", render: (r: any) => titleCase(r.mode) },
        { key: "check_in", label: "In", render: (r: any) => fmtTime(r.check_in) },
        { key: "check_out", label: "Out", render: (r: any) => fmtTime(r.check_out) },
        { key: "hours", label: "Hours", className: "num", render: (r: any) => r.hours ?? hoursBetween(r.check_in, r.check_out) ?? "—" },
        { key: "note", label: "Note" },
      ]} />}
    </Panel>
  );
}

function LeaveTab({ userId, isSelf }: { userId: number; isSelf: boolean }) {
  const bal = useQuery({ queryKey: ["leave-balance", userId], queryFn: () => get<any[]>(`/leave/balance${qs({ user_id: userId })}`) });
  const reqs = useQuery({
    queryKey: ["leave", isSelf ? "mine" : "all"],
    queryFn: () => get<any[]>(`/leave${qs({ scope: isSelf ? "mine" : "all" })}`),
  });
  const rows = (reqs.data ?? []).filter((r) => r.user_id === userId);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {(bal.data ?? []).map((b) => (
          <div key={b.policy_id} className="border border-line p-3">
            <div className="label-caps">{b.category}</div>
            <div className="text-[18px] font-semibold num">{b.remaining ?? "—"}<span className="text-muted text-[12px] font-normal"> remaining</span></div>
            <div className="text-[11.5px] text-muted num">Used {b.used} · Pending {b.pending} · Entitlement {b.entitlement || "not set"}</div>
          </div>
        ))}
      </div>
      <Panel title="Requests" pad={false}>
        <DataTable rows={rows} filter={false} empty="No leave requests." columns={[
          { key: "category", label: "Category" },
          { key: "start_date", label: "From", render: (r: any) => fmtDate(r.start_date) },
          { key: "end_date", label: "To", render: (r: any) => fmtDate(r.end_date) },
          { key: "days", label: "Days", className: "num" },
          { key: "status", label: "Status", render: (r: any) => <Status value={r.status} /> },
          { key: "reason", label: "Reason" },
        ]} />
      </Panel>
    </div>
  );
}

function SalaryTab({ e }: { e: any }) {
  const { has } = useAuth();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ effective_date: todayISO(), monthly_amount: "", currency: "BDT", note: "" });
  const add = useAct(() => post(`/employees/${e.id}/salary`, { ...f, monthly_amount: Number(f.monthly_amount) }), {
    ok: "Salary record added", invalidate: [["employee", String(e.id)]], onDone: () => setOpen(false),
  });
  return (
    <Panel title="Compensation history (confidential)" actions={has("salary.manage") &&
      <Button size="sm" icon={<Plus size={13} />} onClick={() => setOpen(true)}>Add record</Button>}>
      <DataTable rows={e.salary} filter={false} empty="No salary records." columns={[
        { key: "effective_date", label: "Effective", render: (r: any) => fmtDate(r.effective_date) },
        { key: "monthly_amount", label: "Monthly amount", className: "num", render: (r: any) => fmtMoney(r.monthly_amount, r.currency) },
        { key: "note", label: "Note" },
      ]} />
      <Modal open={open} onClose={() => setOpen(false)} title="Add salary record" footer={<>
        <Button onClick={() => setOpen(false)}>Cancel</Button>
        <Button variant="primary" disabled={!f.monthly_amount || add.isPending} onClick={() => add.mutate()}>Save</Button></>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Effective date"><Input type="date" value={f.effective_date} onChange={(x) => setF({ ...f, effective_date: x.target.value })} /></Field>
          <Field label="Currency"><Input value={f.currency} onChange={(x) => setF({ ...f, currency: x.target.value })} /></Field>
          <Field label="Monthly amount"><Input type="number" min={0} value={f.monthly_amount} onChange={(x) => setF({ ...f, monthly_amount: x.target.value })} /></Field>
          <Field label="Note"><Input value={f.note} onChange={(x) => setF({ ...f, note: x.target.value })} /></Field>
        </div>
      </Modal>
    </Panel>
  );
}

function DocumentsTab({ e }: { e: any }) {
  const { has } = useAuth();
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const up = useAct(() => {
    const fd = new FormData();
    fd.append("title", title);
    fd.append("file", file!);
    return upload(`/employees/${e.id}/documents`, fd);
  }, { ok: "Document uploaded", invalidate: [["employee", String(e.id)]], onDone: () => { setTitle(""); setFile(null); } });
  return (
    <div className="space-y-5">
      {has("hr.view_private") && (
        <Panel title="Upload HR document">
          <div className="flex flex-wrap gap-3 items-end">
            <Field label="Title" className="w-64"><Input value={title} onChange={(x) => setTitle(x.target.value)} /></Field>
            <Field label="File"><input type="file" className="text-[12px]" onChange={(x) => setFile(x.target.files?.[0] ?? null)} /></Field>
            <Button variant="primary" icon={<Upload size={13} />} disabled={!title.trim() || !file || up.isPending} onClick={() => up.mutate()}>Upload</Button>
          </div>
        </Panel>
      )}
      <Panel title="HR documents" pad={false}>
        <DataTable rows={e.documents} filter={false} empty="No documents." columns={[
          { key: "title", label: "Title" },
          { key: "original_name", label: "File" },
          { key: "size", label: "Size", className: "num", render: (r: any) => fmtSize(r.size) },
          { key: "created_at", label: "Uploaded", render: (r: any) => fmtDateTime(r.created_at) },
          { key: "dl", label: "", render: (r: any) => <Button size="sm" variant="ghost" icon={<Download size={13} />}
            onClick={() => download(`/employees/${e.id}/documents/${r.id}`)}>Download</Button> },
        ]} />
      </Panel>
    </div>
  );
}

function Checklists({ e }: { e: any }) {
  return (
    <div className="grid lg:grid-cols-2 gap-5">
      <Checklist e={e} field="onboarding_checklist" title="Onboarding checklist" />
      <Checklist e={e} field="offboarding_checklist" title="Offboarding checklist" />
    </div>
  );
}

function Checklist({ e, field, title }: { e: any; field: string; title: string }) {
  const can = !!e.can_edit;
  const items: { text: string; done: boolean }[] = e[field] ?? [];
  const [txt, setTxt] = useState("");
  const save = useAct((next: { text: string; done: boolean }[]) => patch(`/employees/${e.id}`, { [field]: next }), {
    invalidate: [["employee", String(e.id)]],
  });
  const done = items.filter((i) => i.done).length;
  return (
    <Panel title={`${title} · ${done}/${items.length}`}>
      {items.length === 0 && <Empty>No items.</Empty>}
      <ul className="space-y-1.5">
        {items.map((it, i) => (
          <li key={i} className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={!!it.done} disabled={!can || save.isPending} aria-label={it.text}
              onChange={(x) => save.mutate(items.map((y, j) => (j === i ? { ...y, done: x.target.checked } : y)))} />
            <span className={it.done ? "line-through text-muted flex-1" : "flex-1"}>{it.text}</span>
            {can && <button aria-label="Remove item" className="text-muted hover:text-danger"
              onClick={() => save.mutate(items.filter((_, j) => j !== i))}><Trash2 size={13} /></button>}
          </li>
        ))}
      </ul>
      {can && (
        <form className="flex gap-2 mt-3" onSubmit={(x) => { x.preventDefault(); if (txt.trim()) { save.mutate([...items, { text: txt.trim(), done: false }]); setTxt(""); } }}>
          <Input placeholder="Add item…" aria-label={`Add ${title} item`} value={txt} onChange={(x) => setTxt(x.target.value)} />
          <Button type="submit" size="md">Add</Button>
        </form>
      )}
    </Panel>
  );
}
