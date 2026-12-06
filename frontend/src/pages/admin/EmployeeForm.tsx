/** Create / edit employee modal (shared by Employees and EmployeeDetail). */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { get, patch, post } from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { Button, Checkbox, Field, Input, Modal, Select, Textarea } from "../../components/ui";
import { OnceSecret, useAct } from "./shared";

export const EMP_TYPES = ["full_time", "part_time", "contractual", "temporary", "intern"];
export const EMP_STATUSES = ["active", "on_leave", "resigned", "terminated", "inactive"];
const PRIVATE = ["personal_phone", "personal_email", "address", "emergency_contact", "hr_notes"] as const;

export const useDepartments = () => useQuery({ queryKey: ["departments"], queryFn: () => get<any[]>("/departments"), staleTime: 60_000 });
export const useDesignations = () => useQuery({ queryKey: ["designations"], queryFn: () => get<string[]>("/designations"), staleTime: 60_000 });
export const useRoles = () => useQuery({ queryKey: ["roles"], queryFn: () => get<any[]>("/roles"), staleTime: Infinity });

const blank = {
  full_name: "", preferred_name: "", designation: "", department_id: "", joining_date: "", employment_type: "full_time",
  reporting_manager_id: "", work_email: "", phone: "", status: "active", weekly_capacity_hours: "40", skills: "", software: "",
  personal_phone: "", personal_email: "", address: "", emergency_contact: "", hr_notes: "",
};

export function EmployeeFormModal({ open, onClose, employee, onSaved }: {
  open: boolean; onClose: () => void; employee?: any; onSaved?: (id: number) => void;
}) {
  const { has } = useAuth();
  const editing = !!employee;
  const [f, setF] = useState<Record<string, string>>(blank);
  const [withAccount, setWithAccount] = useState(false);
  const [acct, setAcct] = useState({ username: "", role: "employee" });
  const [temp, setTemp] = useState<string | null>(null);
  const deps = useDepartments();
  const desig = useDesignations();
  const roles = useRoles();
  const emps = useQuery({ queryKey: ["employees", ""], queryFn: () => get<any[]>("/employees"), enabled: open });
  const hr = has("hr.view_private");

  useEffect(() => {
    if (!open) return;
    setTemp(null);
    setWithAccount(false);
    setAcct({ username: "", role: "employee" });
    if (employee) {
      const x: Record<string, string> = {};
      Object.keys(blank).forEach((k) => {
        const v = employee[k];
        x[k] = Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v);
      });
      setF(x);
    } else setF(blank);
  }, [open, employee]);

  const set = (k: string) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const grantable = (roles.data ?? []).filter((r) => has("users.manage") || ["employee", "project_manager"].includes(r.key));

  const save = useAct(async () => {
    const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
    const body: any = {
      full_name: f.full_name.trim(), preferred_name: f.preferred_name, designation: f.designation,
      department_id: f.department_id ? Number(f.department_id) : null, joining_date: f.joining_date || null,
      employment_type: f.employment_type, reporting_manager_id: f.reporting_manager_id ? Number(f.reporting_manager_id) : null,
      work_email: f.work_email, phone: f.phone, status: f.status,
      weekly_capacity_hours: f.weekly_capacity_hours ? Number(f.weekly_capacity_hours) : 40,
      skills: list(f.skills), software: list(f.software),
    };
    if (hr) PRIVATE.forEach((k) => { if (!editing ? f[k] : f[k] !== (employee?.[k] ?? "")) body[k] = f[k]; });
    if (withAccount && acct.username.trim()) body.account = { username: acct.username.trim(), role: acct.role };
    return editing ? patch(`/employees/${employee.id}`, body).then((r) => ({ ...r, id: employee.id }))
      : post("/employees", body);
  }, {
    ok: editing ? "Employee updated" : "Employee created",
    invalidate: ["employees", "employee", "users", "users-directory"],
    onDone: (r: any) => {
      if (r.temporary_password) setTemp(r.temporary_password);
      else { onClose(); }
      onSaved?.(r.id);
    },
  });

  const showAccount = !editing || !employee?.user;
  return (
    <Modal open={open} onClose={onClose} wide title={editing ? `Edit ${employee.full_name}` : "New employee"} footer={temp
      ? <Button variant="primary" onClick={onClose}>Done — I have recorded the password</Button>
      : <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!f.full_name.trim() || save.isPending || (withAccount && acct.username.trim().length < 3)}
          onClick={() => save.mutate()}>{save.isPending ? "Saving…" : editing ? "Save changes" : "Create employee"}</Button>
      </>}>
      {temp ? (
        <div className="space-y-3">
          <p className="text-[13px]">Login account <b>{acct.username.trim().toLowerCase()}</b> created.</p>
          <OnceSecret value={temp} />
        </div>
      ) : (
        <>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Full name *"><Input value={f.full_name} onChange={set("full_name")} /></Field>
            <Field label="Preferred name"><Input value={f.preferred_name} onChange={set("preferred_name")} /></Field>
            <Field label="Designation">
              <Select value={f.designation} onChange={set("designation")} placeholder="—"
                options={[...new Set([...(desig.data ?? []), ...(f.designation ? [f.designation] : [])])].map((d) => ({ value: d, label: d }))} />
            </Field>
            <Field label="Department">
              <Select value={f.department_id} onChange={set("department_id")} placeholder="—"
                options={(deps.data ?? []).map((d) => ({ value: d.id, label: d.name }))} />
            </Field>
            <Field label="Employment type"><Select value={f.employment_type} onChange={set("employment_type")} options={EMP_TYPES} /></Field>
            <Field label="Status"><Select value={f.status} onChange={set("status")} options={EMP_STATUSES} /></Field>
            <Field label="Joining date"><Input type="date" value={f.joining_date} onChange={set("joining_date")} /></Field>
            <Field label="Reporting manager">
              <Select value={f.reporting_manager_id} onChange={set("reporting_manager_id")} placeholder="—"
                options={(emps.data ?? []).filter((e) => e.id !== employee?.id).map((e) => ({ value: e.id, label: e.full_name }))} />
            </Field>
            <Field label="Work email"><Input type="email" value={f.work_email} onChange={set("work_email")} /></Field>
            <Field label="Work phone"><Input value={f.phone} onChange={set("phone")} /></Field>
            <Field label="Weekly capacity (hours)" hint="Planning only — not a performance measure">
              <Input type="number" min={0} max={80} value={f.weekly_capacity_hours} onChange={set("weekly_capacity_hours")} /></Field>
            <Field label="Skills" hint="Comma separated"><Input value={f.skills} onChange={set("skills")} /></Field>
            <Field label="Software" hint="Comma separated" className="sm:col-span-2"><Input value={f.software} onChange={set("software")} /></Field>
          </div>
          {hr && (
            <div className="border-t border-line pt-3 space-y-3">
              <div className="label-caps">Restricted HR fields</div>
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Personal phone"><Input value={f.personal_phone} onChange={set("personal_phone")} /></Field>
                <Field label="Personal email"><Input value={f.personal_email} onChange={set("personal_email")} /></Field>
                <Field label="Address" className="sm:col-span-2"><Textarea value={f.address} onChange={set("address")} /></Field>
                <Field label="Emergency contact"><Textarea value={f.emergency_contact} onChange={set("emergency_contact")} /></Field>
                <Field label="HR notes"><Textarea value={f.hr_notes} onChange={set("hr_notes")} /></Field>
              </div>
            </div>
          )}
          {showAccount && (
            <div className="border-t border-line pt-3 space-y-3">
              <Checkbox label="Create a login account for this employee" checked={withAccount} onChange={setWithAccount} />
              {withAccount && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Username" hint="At least 3 characters; letters, digits, . _ -">
                    <Input value={acct.username} onChange={(e) => setAcct({ ...acct, username: e.target.value })} autoComplete="off" /></Field>
                  <Field label="Role">
                    <Select value={acct.role} onChange={(e) => setAcct({ ...acct, role: e.target.value })}
                      options={grantable.map((r) => ({ value: r.key, label: r.name }))} /></Field>
                  <p className="sm:col-span-2 text-[11.5px] text-muted">A temporary password will be generated and shown once.</p>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
