/** Create / edit employee modal (shared by Employees and EmployeeDetail). */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { get, patch, post } from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { Button, Checkbox, Field, Input, Modal, SearchSelect, Select, Textarea } from "../../components/ui";
import { FormSection, OnceSecret, focusFirstInvalid, looksLikeEmail, useAct } from "./shared";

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
  const [tried, setTried] = useState(false);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const deps = useDepartments();
  const desig = useDesignations();
  const roles = useRoles();
  const emps = useQuery({ queryKey: ["employees", ""], queryFn: () => get<any[]>("/employees"), enabled: open });
  const hr = has("hr.view_private");

  useEffect(() => {
    if (!open) return;
    setTemp(null);
    setTried(false);
    setTouched(new Set());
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
  const uname = acct.username.trim();
  const capNum = Number(f.weekly_capacity_hours);
  const errors: Record<string, string | null> = {
    full_name: !f.full_name.trim() ? "Enter the employee's full name." : null,
    work_email: !looksLikeEmail(f.work_email) ? "Enter a valid e-mail address, e.g. name@office.com." : null,
    personal_email: hr && !looksLikeEmail(f.personal_email) ? "Enter a valid e-mail address." : null,
    weekly_capacity_hours: f.weekly_capacity_hours !== "" && (Number.isNaN(capNum) || capNum < 0 || capNum > 80)
      ? "Use a number of hours between 0 and 80." : null,
    username: withAccount && showAccount
      ? (uname.length < 3 ? "Username needs at least 3 characters."
        : !/^[A-Za-z0-9._-]+$/.test(uname) ? "Use only letters, digits, dot, underscore or hyphen." : null)
      : null,
  };
  const invalid = Object.values(errors).some(Boolean);
  // Errors appear once a field has been edited or after a save attempt (not on an untouched form).
  const show = (k: string) => (tried || touched.has(k) ? errors[k] : null);
  const touch = (k: string) => setTouched((t) => (t.has(k) ? t : new Set(t).add(k)));
  const trySave = () => {
    if (invalid) { setTried(true); focusFirstInvalid(); return; }
    save.mutate();
  };
  const deptOpts = (deps.data ?? []).map((d) => ({ value: d.id, label: d.name }));
  const desigOpts = [...new Set([...(desig.data ?? []), ...(f.designation ? [f.designation] : [])])].map((d) => ({ value: d, label: d }));
  const mgrOpts = (emps.data ?? []).filter((e) => e.id !== employee?.id)
    .map((e) => ({ value: e.id, label: e.full_name, sub: e.designation || undefined }));

  return (
    <Modal open={open} onClose={onClose} wide title={editing ? `Edit ${employee.full_name}` : "New employee"} footer={temp
      ? <Button variant="primary" onClick={onClose}>Done — I have recorded the password</Button>
      : <>
        {tried && invalid && <span role="status" className="mr-auto self-center text-[12.5px] text-danger">Check the highlighted fields.</span>}
        <Button onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button variant="primary" loading={save.isPending} onClick={trySave}>{editing ? "Save changes" : "Create employee"}</Button>
      </>}>
      {temp ? (
        <div className="space-y-3">
          <p className="text-[14px]">Login account <b>{acct.username.trim().toLowerCase()}</b> created.</p>
          <OnceSecret value={temp} />
        </div>
      ) : (
        <form className="space-y-6" noValidate onSubmit={(e) => { e.preventDefault(); trySave(); }}>
          <p className="text-[12.5px] text-muted"><span className="text-danger" aria-hidden>*</span> Required field</p>
          <FormSection title="Profile">
            <Field label="Full name" required error={show("full_name")}>
              <Input value={f.full_name} onChange={set("full_name")} onBlur={() => touch("full_name")} aria-invalid={!!show("full_name") || undefined} />
            </Field>
            <Field label="Preferred name" optional><Input value={f.preferred_name} onChange={set("preferred_name")} /></Field>
            <Field label="Designation" optional>
              <SearchSelect options={desigOpts} value={f.designation} onChange={(v) => setF((s) => ({ ...s, designation: v }))} placeholder="Search designations…" />
            </Field>
            <Field label="Department" optional>
              <SearchSelect options={deptOpts} value={f.department_id} onChange={(v) => setF((s) => ({ ...s, department_id: v }))} placeholder="Search departments…" />
            </Field>
            <Field label="Employment type"><Select value={f.employment_type} onChange={set("employment_type")} options={EMP_TYPES} /></Field>
            <Field label="Status"><Select value={f.status} onChange={set("status")} options={EMP_STATUSES} /></Field>
            <Field label="Joining date" optional><Input type="date" value={f.joining_date} onChange={set("joining_date")} /></Field>
            <Field label="Reporting manager" optional>
              <SearchSelect options={mgrOpts} value={f.reporting_manager_id} onChange={(v) => setF((s) => ({ ...s, reporting_manager_id: v }))} placeholder="Search employees…" />
            </Field>
          </FormSection>
          <FormSection title="Work contact" className="border-t border-line pt-5">
            <Field label="Work email" optional error={show("work_email")}>
              <Input type="email" value={f.work_email} onChange={set("work_email")} onBlur={() => touch("work_email")} aria-invalid={!!show("work_email") || undefined} />
            </Field>
            <Field label="Work phone" optional><Input type="tel" value={f.phone} onChange={set("phone")} /></Field>
          </FormSection>
          <FormSection title="Planning and skills" className="border-t border-line pt-5">
            <Field label="Weekly capacity (hours)" hint="Planning only — not a performance measure" error={show("weekly_capacity_hours")}>
              <Input type="number" min={0} max={80} value={f.weekly_capacity_hours} onChange={set("weekly_capacity_hours")}
                onBlur={() => touch("weekly_capacity_hours")} aria-invalid={!!show("weekly_capacity_hours") || undefined} /></Field>
            <Field label="Skills" optional hint="Comma separated"><Input value={f.skills} onChange={set("skills")} /></Field>
            <Field label="Software" optional hint="Comma separated" className="sm:col-span-2"><Input value={f.software} onChange={set("software")} /></Field>
          </FormSection>
          {hr && (
            <FormSection title="Restricted HR fields" className="border-t border-line pt-5"
              description="Visible only to HR-authorised staff and the employee themself.">
              <Field label="Personal phone" optional><Input type="tel" value={f.personal_phone} onChange={set("personal_phone")} /></Field>
              <Field label="Personal email" optional error={show("personal_email")}>
                <Input type="email" value={f.personal_email} onChange={set("personal_email")} onBlur={() => touch("personal_email")} aria-invalid={!!show("personal_email") || undefined} />
              </Field>
              <Field label="Address" optional className="sm:col-span-2"><Textarea value={f.address} onChange={set("address")} /></Field>
              <Field label="Emergency contact" optional><Textarea value={f.emergency_contact} onChange={set("emergency_contact")} /></Field>
              <Field label="HR notes" optional><Textarea value={f.hr_notes} onChange={set("hr_notes")} /></Field>
            </FormSection>
          )}
          {showAccount && (
            <div className="border-t border-line pt-5 space-y-3">
              <h3 className="text-[15px] font-semibold">Login account</h3>
              <Checkbox label="Create a login account for this employee" checked={withAccount} onChange={setWithAccount} />
              {withAccount && (
                <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
                  <Field label="Username" required error={show("username")} hint="At least 3 characters; letters, digits, . _ -">
                    <Input value={acct.username} onChange={(e) => setAcct({ ...acct, username: e.target.value })} onBlur={() => touch("username")}
                      autoComplete="off" aria-invalid={!!show("username") || undefined} /></Field>
                  <Field label="Role" required>
                    <Select value={acct.role} onChange={(e) => setAcct({ ...acct, role: e.target.value })}
                      options={grantable.map((r) => ({ value: r.key, label: r.name }))} /></Field>
                  <p className="sm:col-span-2 text-[12.5px] text-muted">A temporary password will be generated and shown once.</p>
                </div>
              )}
            </div>
          )}
        </form>
      )}
    </Modal>
  );
}
