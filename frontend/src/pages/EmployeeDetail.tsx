import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Download, FileText, FolderKanban, ListChecks, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { download, get, patch, post, qs, upload } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import {
  Avatar, Badge, Button, DataTable, Empty, ErrorBox, Field, IconButton, Input, KV, Modal, Page, PageHeader, Panel, Spinner, Stat,
  Status, Tabs, fmtDate, fmtDateTime, fmtMoney, fmtSize, fmtTime, sentence, todayISO,
} from "../components/ui";
import { EmployeeFormModal } from "./admin/EmployeeForm";
import { focusFirstInvalid, hoursBetween, monthLabel, shiftMonth, useAct } from "./admin/shared";

type Tab = "overview" | "work" | "attendance" | "leave" | "hr" | "salary" | "documents" | "checklists";

export default function EmployeeDetail() {
  const { id } = useParams();
  const { has, me } = useAuth();
  const [tab, setTab] = useState<Tab>("overview");
  const [edit, setEdit] = useState(false);
  const q = useQuery({ queryKey: ["employee", id], queryFn: () => get<any>(`/employees/${id}`) });
  if (q.isLoading) return <><PageHeader title="Employee" crumbs={[{ label: "Employees", to: "/employees" }]} /><Page><Spinner /></Page></>;
  if (q.error || !q.data) return <><PageHeader title="Employee" crumbs={[{ label: "Employees", to: "/employees" }]} /><Page><ErrorBox error={q.error ?? "Not found"} /></Page></>;
  const e = q.data;
  const isSelf = !!e.user_id && e.user_id === me?.user.id;
  const privateReturned = "personal_phone" in e;
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "overview", label: "Overview" },
    { key: "work", label: "Work", count: e.projects?.length },
  ];
  if (e.user_id && (isSelf || has("attendance.view_all"))) tabs.push({ key: "attendance", label: "Attendance" });
  if (e.user_id && (isSelf || has("leave.approve"))) tabs.push({ key: "leave", label: "Leave" });
  if (privateReturned && (has("hr.view_private") || isSelf)) tabs.push({ key: "hr", label: "Private HR details" });
  if (has("salary.view") && e.salary) tabs.push({ key: "salary", label: "Salary", count: e.salary.length });
  if (e.documents) tabs.push({ key: "documents", label: "Documents", count: e.documents.length });
  tabs.push({ key: "checklists", label: "On- and offboarding" });

  return (
    <>
      <PageHeader crumbs={[{ label: "Employees", to: "/employees" }, { label: e.full_name }]}
        title={<span className="flex items-center gap-3"><Avatar name={e.full_name} size={36} />{e.full_name}</span>}
        subtitle={<span className="flex gap-x-2 gap-y-1 items-center flex-wrap text-[13.5px]">
          <span>{e.designation || "No designation"}</span><span aria-hidden>·</span><span>{e.department || "No department"}</span>
          {e.employee_code && <><span aria-hidden>·</span><span className="num">{e.employee_code}</span></>}
          <Status value={e.status} /></span>}
        actions={e.can_edit && <Button icon={<Pencil size={14} />} onClick={() => setEdit(true)}>Edit employee</Button>} />
      <div className="px-6"><Tabs tabs={tabs} value={tab} onChange={setTab} /></div>
      <Page>
        {tab === "overview" && <Overview e={e} />}
        {tab === "work" && <Work e={e} />}
        {tab === "attendance" && <AttendanceTab userId={e.user_id} />}
        {tab === "leave" && <LeaveTab userId={e.user_id} isSelf={isSelf} />}
        {tab === "hr" && <Panel title="Restricted HR information" subtitle="Visible only to HR-authorised staff and the employee themself.">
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
    <div className="grid lg:grid-cols-2 gap-6">
      <Panel title="Profile">
        <KV items={[
          ["Full name", e.full_name], ["Preferred name", e.preferred_name || "—"], ["Designation", e.designation || "—"],
          ["Department", e.department || "—"], ["Employment type", sentence(e.employment_type)], ["Joining date", fmtDate(e.joining_date)],
          ["Reporting manager", e.reporting_manager_id ? <Link className="hover:underline" to={`/employees/${e.reporting_manager_id}`}>{e.reporting_manager || "—"}</Link> : "—"],
          ["Weekly capacity", `${e.weekly_capacity_hours ?? 40} h (planning)`],
        ]} />
      </Panel>
      <Panel title="Work contact">
        <KV items={[
          ["Work email", e.work_email ? <a className="hover:underline" href={`mailto:${e.work_email}`}>{e.work_email}</a> : "—"],
          ["Work phone", e.phone || "—"],
          ["Login", e.user ? <span className="inline-flex items-center gap-1.5 flex-wrap">{e.user.username} · {e.user.role_name}{!e.user.active && <Badge tone="muted">Inactive</Badge>}</span> : "No login account"],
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
        <Panel title="Workload" subtitle="Next 14 days — for planning only, not a performance measure">
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <Stat label="Active tasks" value={w.active_tasks ?? "—"} />
            <Stat label="Estimated remaining" value={w.estimated_remaining_hours != null ? <>{w.estimated_remaining_hours}<span className="text-[15px] text-muted font-normal"> h</span></> : "—"} />
            <Stat label="Capacity" value={w.capacity_hours != null ? <>{w.capacity_hours}<span className="text-[15px] text-muted font-normal"> h</span></> : "—"} />
            <Stat label="Load" value={w.load_pct != null ? `${w.load_pct}%` : "—"} />
            <Stat label="Upcoming deadlines" value={w.upcoming_deadlines ?? "—"} />
            <Stat label="Overdue" value={w.overdue ?? "—"} tone={w.overdue ? "danger" : undefined} hint={w.overdue ? "Tasks past their deadline" : undefined} />
          </div>
        </Panel>
      )}
      <Panel title="Projects" subtitle={(e.projects ?? []).length ? `${e.projects.length} visible ${e.projects.length === 1 ? "membership" : "memberships"}` : undefined} pad={false}>
        {(e.projects ?? []).length === 0 ? <div className="p-4"><Empty icon={<FolderKanban size={20} />}>No visible project memberships.</Empty></div> : (
          <div className="overflow-x-auto">
            <table className="ds">
              <thead><tr><th>Code</th><th>Project</th><th>Role</th><th>Status</th></tr></thead>
              <tbody>{e.projects.map((p: any) => (
                <tr key={p.id}><td className="num whitespace-nowrap"><Link className="hover:underline font-medium" to={`/projects/${p.id}`}>{p.code}</Link></td>
                  <td>{p.name}</td><td>{sentence(p.role)}</td><td><Status value={p.status} /></td></tr>))}</tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Open tasks" pad={false}>
        {!e.user_id ? <div className="p-4"><Empty icon={<ListChecks size={20} />}>No login account — tasks cannot be assigned.</Empty></div>
          : tasks.isLoading ? <div className="p-4"><Spinner /></div>
          : <div className="p-4"><DataTable rows={Array.isArray(taskRows) ? taskRows : []} onRowClick={undefined} empty="No open tasks visible to you."
            initialSort={{ key: "deadline", dir: 1 }} columns={[
            { key: "title", label: "Task", render: (t: any) => <Link className="hover:underline font-medium" to={`/tasks/${t.id}`}>{t.title}</Link> },
            { key: "project", label: "Project", sort: (t: any) => t.project_code ?? t.project?.code ?? "", render: (t: any) => t.project_code ?? t.project?.code ?? "—" },
            { key: "status", label: "Status", render: (t: any) => <span className="inline-flex gap-1.5 flex-wrap"><Status value={t.status} />{t.overdue && <Status value="overdue" />}</span> },
            { key: "deadline", label: "Deadline", sort: (t: any) => t.deadline ?? "9999", render: (t: any) => <span className={t.overdue ? "text-danger font-medium num" : "num"}>{fmtDate(t.deadline)}</span> },
          ]} /></div>}
      </Panel>
    </div>
  );
}

function AttendanceTab({ userId }: { userId: number }) {
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const q = useQuery({ queryKey: ["attendance", month, userId], queryFn: () => get<any>(`/attendance${qs({ month, user_id: userId })}`) });
  return (
    <Panel title={`Attendance — ${monthLabel(month)}`} actions={<>
      <IconButton label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={16} /></IconButton>
      <IconButton label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={16} /></IconButton></>}>
      {q.isLoading ? <Spinner /> : <DataTable rows={q.data?.records ?? []} filter={false} empty="No attendance recorded this month." columns={[
        { key: "work_date", label: "Date", render: (r: any) => fmtDate(r.work_date) },
        { key: "mode", label: "Mode", render: (r: any) => sentence(r.mode) },
        { key: "check_in", label: "In", render: (r: any) => fmtTime(r.check_in) },
        { key: "check_out", label: "Out", render: (r: any) => fmtTime(r.check_out) },
        { key: "hours", label: "Hours", align: "right", sort: (r: any) => r.hours ?? hoursBetween(r.check_in, r.check_out) ?? -1, render: (r: any) => r.hours ?? hoursBetween(r.check_in, r.check_out) ?? "—" },
        { key: "note", label: "Note", render: (r: any) => r.note || "—" },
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
      {bal.isLoading ? <Spinner label="Loading leave balance…" /> : (bal.data ?? []).length > 0 && (
        <section aria-label="Leave balance" className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
          {(bal.data ?? []).map((b) => (
            <div key={b.policy_id} className="border border-line rounded-sm px-4 py-3 flex flex-col gap-1">
              <div className="text-[13px] text-muted">{sentence(b.category)}</div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-[30px] font-semibold num leading-none tracking-tight">{b.remaining ?? "—"}</span>
                <span className="text-[12.5px] text-muted">{b.remaining == null ? "no entitlement set" : "days remaining"}</span>
              </div>
              <dl className="text-[12.5px] text-muted num flex flex-wrap gap-x-3">
                <div className="flex gap-1"><dt>Used</dt><dd className="text-ink">{b.used}</dd></div>
                <div className="flex gap-1"><dt>Pending</dt><dd className="text-ink">{b.pending}</dd></div>
                <div className="flex gap-1"><dt>Entitlement</dt><dd className="text-ink">{b.entitlement || "not set"}</dd></div>
              </dl>
            </div>
          ))}
        </section>
      )}
      <Panel title="Leave requests" pad={false}>
        <div className="p-4"><DataTable rows={rows} filter={false} empty="No leave requests." initialSort={{ key: "start_date", dir: -1 }} columns={[
          { key: "category", label: "Category", render: (r: any) => sentence(r.category) },
          { key: "start_date", label: "From", render: (r: any) => fmtDate(r.start_date) },
          { key: "end_date", label: "To", render: (r: any) => fmtDate(r.end_date) },
          { key: "days", label: "Days", align: "right" },
          { key: "status", label: "Status", render: (r: any) => <Status value={r.status} /> },
          { key: "reason", label: "Reason", render: (r: any) => r.reason || "—" },
        ]} /></div>
      </Panel>
    </div>
  );
}

function SalaryTab({ e }: { e: any }) {
  const { has } = useAuth();
  const [open, setOpen] = useState(false);
  const blank = { effective_date: todayISO(), monthly_amount: "", currency: "BDT", note: "" };
  const [f, setF] = useState(blank);
  const [tried, setTried] = useState(false);
  const add = useAct(() => post(`/employees/${e.id}/salary`, { ...f, currency: f.currency.trim().toUpperCase(), monthly_amount: Number(f.monthly_amount) }), {
    ok: "Salary record added", invalidate: [["employee", String(e.id)]], onDone: () => setOpen(false),
  });
  const amt = Number(f.monthly_amount);
  const errors = {
    effective_date: !f.effective_date ? "Choose the date the amount takes effect." : null,
    monthly_amount: f.monthly_amount === "" ? "Enter the monthly amount." : Number.isNaN(amt) || amt < 0 ? "Enter a positive number." : null,
    currency: !/^[A-Za-z]{3}$/.test(f.currency.trim()) ? "Use a 3-letter currency code, e.g. BDT." : null,
  };
  const invalid = Object.values(errors).some(Boolean);
  const openForm = () => { setF(blank); setTried(false); setOpen(true); };
  const save = () => { if (invalid) { setTried(true); focusFirstInvalid(); return; } add.mutate(); };
  return (
    <Panel title="Compensation history" subtitle="Confidential — visible only with salary permission" pad={false} actions={has("salary.manage") &&
      <Button icon={<Plus size={14} />} onClick={openForm}>Add record</Button>}>
      <div className="p-4"><DataTable rows={e.salary} filter={false} empty="No salary records." initialSort={{ key: "effective_date", dir: -1 }} columns={[
        { key: "effective_date", label: "Effective from", render: (r: any) => fmtDate(r.effective_date) },
        { key: "monthly_amount", label: "Monthly amount", align: "right", render: (r: any) => fmtMoney(r.monthly_amount, r.currency) },
        { key: "note", label: "Note", render: (r: any) => r.note || "—" },
      ]} /></div>
      <Modal open={open} onClose={() => setOpen(false)} title="Add salary record" footer={<>
        <Button onClick={() => setOpen(false)} disabled={add.isPending}>Cancel</Button>
        <Button variant="primary" loading={add.isPending} onClick={save}>Save record</Button></>}>
        <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
          <Field label="Effective date" required error={tried ? errors.effective_date : null}>
            <Input type="date" value={f.effective_date} onChange={(x) => setF({ ...f, effective_date: x.target.value })} aria-invalid={(tried && !!errors.effective_date) || undefined} /></Field>
          <Field label="Currency" required error={tried ? errors.currency : null}>
            <Input value={f.currency} maxLength={3} onChange={(x) => setF({ ...f, currency: x.target.value })} aria-invalid={(tried && !!errors.currency) || undefined} /></Field>
          <Field label="Monthly amount" required error={tried ? errors.monthly_amount : null}>
            <Input type="number" min={0} inputMode="decimal" className="num" value={f.monthly_amount} onChange={(x) => setF({ ...f, monthly_amount: x.target.value })}
              aria-invalid={(tried && !!errors.monthly_amount) || undefined} /></Field>
          <Field label="Note" optional><Input value={f.note} onChange={(x) => setF({ ...f, note: x.target.value })} /></Field>
        </div>
      </Modal>
    </Panel>
  );
}

function DocumentsTab({ e }: { e: any }) {
  const { has } = useAuth();
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const [tried, setTried] = useState(false);
  const up = useAct(() => {
    const fd = new FormData();
    fd.append("title", title.trim());
    fd.append("file", file!);
    return upload(`/employees/${e.id}/documents`, fd);
  }, { ok: "Document uploaded", invalidate: [["employee", String(e.id)]], onDone: () => { setTitle(""); setFile(null); setTried(false); setInputKey((k) => k + 1); } });
  const errs = { title: !title.trim() ? "Enter a document title." : null, file: !file ? "Choose a file to upload." : null };
  const go = () => { if (errs.title || errs.file) { setTried(true); return; } up.mutate(); };
  return (
    <div className="space-y-6">
      {has("hr.view_private") && (
        <Panel title="Upload HR document" subtitle="Stored with restricted access.">
          <div className="grid sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-x-4 gap-y-3 items-start max-w-4xl">
            <Field label="Title" required error={tried ? errs.title : null}>
              <Input value={title} onChange={(x) => setTitle(x.target.value)} aria-invalid={(tried && !!errs.title) || undefined} /></Field>
            <Field label="File" required error={tried ? errs.file : null}>
              <input key={inputKey} type="file" className="block w-full text-[13px] h-9 py-1.5 file:mr-3 file:h-7 file:px-2.5 file:border file:border-line-strong file:rounded-sm file:bg-bg file:text-[13px]"
                onChange={(x) => setFile(x.target.files?.[0] ?? null)} /></Field>
            <div className="lg:pt-6"><Button variant="primary" icon={<Upload size={14} />} loading={up.isPending} onClick={go}>Upload</Button></div>
          </div>
        </Panel>
      )}
      <Panel title="HR documents" pad={false}>
        <div className="p-4"><DataTable rows={e.documents} filter={false} empty={<Empty icon={<FileText size={20} />}>No documents.</Empty>} columns={[
          { key: "title", label: "Title", render: (r: any) => <span className="font-medium">{r.title}</span> },
          { key: "original_name", label: "File" },
          { key: "size", label: "Size", align: "right", render: (r: any) => fmtSize(r.size) },
          { key: "created_at", label: "Uploaded", render: (r: any) => fmtDateTime(r.created_at) },
          { key: "dl", label: "Actions", noSort: true, align: "right", render: (r: any) => <Button size="sm" variant="ghost" icon={<Download size={13} />}
            onClick={() => download(`/employees/${e.id}/documents/${r.id}`)}>Download</Button> },
        ]} /></div>
      </Panel>
    </div>
  );
}

function Checklists({ e }: { e: any }) {
  return (
    <div className="grid lg:grid-cols-2 gap-6">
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
    <Panel title={title} subtitle={items.length ? <span className="num">{done} of {items.length} done</span> : undefined}>
      {items.length === 0 && <Empty>No items yet.</Empty>}
      <ul className="divide-y divide-line">
        {items.map((it, i) => (
          <li key={i} className="flex items-center gap-2.5 text-[14px] min-h-[40px]">
            <input type="checkbox" checked={!!it.done} disabled={!can || save.isPending} aria-label={it.text} className="accent-[var(--ds-text)] h-4 w-4"
              onChange={(x) => save.mutate(items.map((y, j) => (j === i ? { ...y, done: x.target.checked } : y)))} />
            <span className={it.done ? "line-through text-muted flex-1" : "flex-1"}>{it.text}</span>
            {can && <IconButton label="Remove item" tipPos="left" disabled={save.isPending} className="text-muted hover:text-danger"
              onClick={() => save.mutate(items.filter((_, j) => j !== i))}><Trash2 size={14} /></IconButton>}
          </li>
        ))}
      </ul>
      {can && (
        <form className="flex gap-2 mt-3" onSubmit={(x) => { x.preventDefault(); if (txt.trim() && !save.isPending) { save.mutate([...items, { text: txt.trim(), done: false }]); setTxt(""); } }}>
          <Input placeholder="Add item…" aria-label={`Add ${title.toLowerCase()} item`} value={txt} onChange={(x) => setTxt(x.target.value)} />
          <Button type="submit" icon={<Plus size={14} />} loading={save.isPending} disabled={!txt.trim()}>Add</Button>
        </form>
      )}
    </Panel>
  );
}
