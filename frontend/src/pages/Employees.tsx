import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Users } from "lucide-react";
import { get, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Avatar, Badge, Button, DataTable, Empty, ErrorBox, Field, Page, PageHeader, SearchSelect, Select, Spinner, Status, sentence } from "../components/ui";
import { EMP_STATUSES, EmployeeFormModal, useDepartments } from "./admin/EmployeeForm";
import { useNewParam } from "./admin/shared";

export default function Employees() {
  const { has } = useAuth();
  const nav = useNavigate();
  const [status, setStatus] = useState("active");
  const [dept, setDept] = useState("");
  const [designation, setDesignation] = useState("");
  const [open, setOpen] = useNewParam();
  const deps = useDepartments();
  const q = useQuery({
    queryKey: ["employees", status, dept],
    queryFn: () => get<any[]>(`/employees${qs({ status, department_id: dept })}`),
  });
  const rows = (q.data ?? []).filter((e) => !designation || e.designation === designation);
  const designations = [...new Set((q.data ?? []).map((e) => e.designation).filter(Boolean))].sort();
  const canManage = has("employees.manage");
  const filtered = status !== "active" || !!dept || !!designation;

  return (
    <>
      <PageHeader title="Employees" subtitle="Office directory — work contact details only"
        actions={canManage && <Button variant="primary" icon={<Plus size={15} />} onClick={() => setOpen(true)}>New employee</Button>} />
      <Page>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 items-end max-w-[1000px]">
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value)} options={EMP_STATUSES} placeholder="All statuses" />
          </Field>
          <Field label="Department">
            <SearchSelect value={dept} onChange={setDept} placeholder="All departments"
              options={(deps.data ?? []).map((d) => ({ value: d.id, label: d.name }))} />
          </Field>
          <Field label="Designation">
            <SearchSelect value={designation} onChange={setDesignation} placeholder="All designations"
              options={designations.map((d) => ({ value: d, label: d }))} />
          </Field>
          <div className="flex items-center gap-3 h-9">
            <span className="text-muted text-[13px] num" aria-live="polite">{rows.length} {rows.length === 1 ? "person" : "people"}</span>
            {filtered && <Button variant="ghost" onClick={() => { setStatus("active"); setDept(""); setDesignation(""); }}>Reset filters</Button>}
          </div>
        </div>
        <ErrorBox error={q.error} />
        {q.isLoading ? <Spinner /> : (
          <DataTable rows={rows} onRowClick={(r) => nav(`/employees/${r.id}`)} initialSort={{ key: "name", dir: 1 }} caption="Employees"
            empty={<Empty icon={<Users size={20} />}>No employees match these filters.</Empty>} columns={[
            { key: "name", label: "Name", sort: (r) => r.full_name, render: (r) => (
              <span className="flex items-center gap-2.5 min-w-[200px]">
                <Avatar name={r.full_name} size={28} />
                <span className="min-w-0">
                  <span className="font-medium">{r.full_name}</span>
                  {r.preferred_name && <span className="text-muted"> ({r.preferred_name})</span>}
                  <span className="block text-[12px] text-muted num">{r.employee_code}</span>
                </span>
              </span>) },
            { key: "designation", label: "Designation", render: (r) => r.designation || "—" },
            { key: "department", label: "Department", render: (r) => r.department || "—" },
            { key: "employment_type", label: "Type", render: (r) => <span className="whitespace-nowrap">{sentence(r.employment_type)}</span> },
            { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
            { key: "work_email", label: "Work email", render: (r) => r.work_email
              ? <a href={`mailto:${r.work_email}`} onClick={(e) => e.stopPropagation()} title={r.work_email} className="hover:underline block max-w-[240px] truncate">{r.work_email}</a> : "—" },
            { key: "phone", label: "Work phone", render: (r) => r.phone ? <span className="whitespace-nowrap">{r.phone}</span> : "—" },
            { key: "active_tasks", label: "Open tasks", align: "right", sort: (r) => r.active_tasks ?? -1, render: (r) => r.active_tasks ?? "—" },
            ...(canManage ? [{ key: "account", label: "Login", sort: (r: any) => r.user?.username ?? "", render: (r: any) => r.user
              ? <span className="inline-flex items-center gap-1.5 text-[13px]">{r.user.username}{!r.user.active && <Badge tone="muted">Inactive</Badge>}</span>
              : <span className="text-muted text-[13px]">None</span> }] : []),
          ]} />
        )}
      </Page>
      {canManage && <EmployeeFormModal open={open} onClose={() => setOpen(false)} />}
    </>
  );
}
