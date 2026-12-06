import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { get, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Avatar, Button, DataTable, ErrorBox, Field, Page, PageHeader, Select, Spinner, Status, titleCase } from "../components/ui";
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

  return (
    <>
      <PageHeader title="Employees" subtitle="Office directory — work contact details only"
        actions={canManage && <Button variant="primary" icon={<Plus size={14} />} onClick={() => setOpen(true)}>New employee</Button>} />
      <Page>
        <div className="flex flex-wrap gap-3 items-end">
          <Field label="Status" className="w-40">
            <Select value={status} onChange={(e) => setStatus(e.target.value)} options={EMP_STATUSES} placeholder="All statuses" />
          </Field>
          <Field label="Department" className="w-48">
            <Select value={dept} onChange={(e) => setDept(e.target.value)} placeholder="All departments"
              options={(deps.data ?? []).map((d) => ({ value: d.id, label: d.name }))} />
          </Field>
          <Field label="Designation" className="w-52">
            <Select value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="All designations"
              options={designations.map((d) => ({ value: d, label: d }))} />
          </Field>
          <div className="text-muted text-[12px] pb-2 num">{rows.length} people</div>
        </div>
        <ErrorBox error={q.error} />
        {q.isLoading ? <Spinner /> : (
          <DataTable rows={rows} onRowClick={(r) => nav(`/employees/${r.id}`)} initialSort={{ key: "name", dir: 1 }} columns={[
            { key: "name", label: "Name", sort: (r) => r.full_name, render: (r) => (
              <span className="flex items-center gap-2">
                <Avatar name={r.full_name} />
                <span>
                  <span className="font-medium">{r.full_name}</span>
                  {r.preferred_name && <span className="text-muted"> ({r.preferred_name})</span>}
                  <span className="block text-[11px] text-muted num">{r.employee_code}</span>
                </span>
              </span>) },
            { key: "designation", label: "Designation" },
            { key: "department", label: "Department", render: (r) => r.department || "—" },
            { key: "employment_type", label: "Type", render: (r) => titleCase(r.employment_type) },
            { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
            { key: "work_email", label: "Work email", render: (r) => r.work_email
              ? <a href={`mailto:${r.work_email}`} onClick={(e) => e.stopPropagation()} className="hover:underline">{r.work_email}</a> : "—" },
            { key: "phone", label: "Work phone", render: (r) => r.phone || "—" },
            { key: "active_tasks", label: "Open tasks", className: "num text-right", render: (r) => r.active_tasks ?? "—" },
            ...(canManage ? [{ key: "account", label: "Login", render: (r: any) => r.user
              ? <span className="text-[12px]">{r.user.username}{!r.user.active && <span className="text-danger"> (inactive)</span>}</span>
              : <span className="text-muted text-[12px]">none</span> }] : []),
          ]} />
        )}
      </Page>
      {canManage && <EmployeeFormModal open={open} onClose={() => setOpen(false)} />}
    </>
  );
}
