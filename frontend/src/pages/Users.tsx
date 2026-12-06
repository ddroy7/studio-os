import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, KeyRound, LogOut, ShieldPlus } from "lucide-react";
import { get, patch, post, put } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import {
  Badge, Button, Checkbox, DataTable, ErrorBox, Modal, Page, PageHeader, Panel, Select, Spinner, Tabs, fmtDateTime,
} from "../components/ui";
import { useRoles } from "./admin/EmployeeForm";
import { GRANTABLE, OnceSecret, ROLE_PERMS, useAct } from "./admin/shared";

type Tab = "accounts" | "matrix";

export default function Users() {
  const [tab, setTab] = useState<Tab>("accounts");
  return (
    <>
      <PageHeader title="User management" subtitle="Login accounts, roles and special permissions. Login accounts are created from an employee profile." />
      <div className="px-6"><Tabs tabs={[{ key: "accounts", label: "Accounts" }, { key: "matrix", label: "Roles & permissions" }]} value={tab} onChange={setTab} /></div>
      <Page>{tab === "accounts" ? <Accounts /> : <Matrix />}</Page>
    </>
  );
}

const canGrantRole = (has: (p: string) => boolean, role: string) =>
  has("users.manage") || (has("employees.manage") && ["employee", "project_manager"].includes(role));

function Accounts() {
  const { has, me } = useAuth();
  const roles = useRoles();
  const q = useQuery({ queryKey: ["users"], queryFn: () => get<any[]>("/users") });
  const [temp, setTemp] = useState<{ user: string; pw: string } | null>(null);
  const [perms, setPerms] = useState<any>(null);
  const inv = ["users", "users-directory", "employees"];
  const setRole = useAct((a: { id: number; role: string }) => patch(`/users/${a.id}/role`, { role: a.role }), { ok: "Role changed; the user's sessions were signed out", invalidate: inv });
  const setActive = useAct((a: { id: number; active: boolean }) => post(`/users/${a.id}/active`, { active: a.active }),
    { ok: (_r: any) => "Account updated", invalidate: inv });
  const reset = useAct((u: any) => post<any>(`/users/${u.id}/reset-password`), {
    invalidate: inv, onDone: (r: any, u: any) => setTemp({ user: u.username, pw: r.temporary_password }),
  });
  const revoke = useAct((id: number) => post<any>(`/users/${id}/revoke-sessions`), { ok: (r: any) => `${r.revoked} session(s) revoked` });
  const um = has("users.manage");
  return (
    <>
      <ErrorBox error={q.error} />
      {q.isLoading ? <Spinner /> : (
        <DataTable rows={q.data ?? []} initialSort={{ key: "name", dir: 1 }} columns={[
          { key: "name", label: "Name", render: (u: any) => <span>
            {u.employee_id ? <Link className="hover:underline font-medium" to={`/employees/${u.employee_id}`}>{u.name}</Link> : <span className="font-medium">{u.name}</span>}
            {u.is_demo && <Badge>demo</Badge>}</span> },
          { key: "username", label: "Username", render: (u: any) => <code className="text-[12px]">{u.username}</code> },
          { key: "role", label: "Role", sort: (u: any) => u.role_name, render: (u: any) => um && u.id !== me?.user.id
            ? <Select aria-label={`Role for ${u.username}`} className="!h-7 w-52" value={u.role} disabled={setRole.isPending}
              onChange={(e) => confirm(`Change ${u.username}'s role to ${e.target.selectedOptions[0].text}? Their sessions will be signed out.`)
                && setRole.mutate({ id: u.id, role: e.target.value })}
              options={(roles.data ?? []).map((r) => ({ value: r.key, label: r.name }))} />
            : u.role_name },
          { key: "active", label: "Status", sort: (u: any) => (u.active ? 0 : 1), render: (u: any) => <span className="flex gap-1">
            {u.active ? <Badge tone="ok">Active</Badge> : <Badge tone="danger">Inactive</Badge>}{u.locked && <Badge tone="warn">Locked</Badge>}</span> },
          { key: "last_login_at", label: "Last login", render: (u: any) => fmtDateTime(u.last_login_at) },
          { key: "extra_permissions", label: "Special permissions", sort: (u: any) => u.extra_permissions.length, render: (u: any) =>
            u.extra_permissions.length ? <span className="flex flex-wrap gap-1">{u.extra_permissions.map((p: string) => <Badge key={p} tone="info">{p}</Badge>)}</span> : "—" },
          { key: "act", label: "", render: (u: any) => u.id === me?.user.id ? <span className="text-muted text-[12px]">you</span> : canGrantRole(has, u.role) && (
            <span className="flex gap-1 justify-end">
              <Button size="sm" variant="ghost" onClick={() => confirm(`${u.active ? "Deactivate" : "Activate"} ${u.username}?${u.active ? " All sessions will be signed out." : ""}`)
                && setActive.mutate({ id: u.id, active: !u.active })}>{u.active ? "Deactivate" : "Activate"}</Button>
              <Button size="sm" variant="ghost" icon={<KeyRound size={13} />} onClick={() => confirm(`Issue a new temporary password for ${u.username}? Their current password stops working and all sessions are signed out.`)
                && reset.mutate(u)}>Reset password</Button>
              {um && <Button size="sm" variant="ghost" icon={<LogOut size={13} />} onClick={() => confirm(`Sign ${u.username} out everywhere?`) && revoke.mutate(u.id)}>Revoke sessions</Button>}
              {has("permissions.manage") && <Button size="sm" variant="ghost" icon={<ShieldPlus size={13} />} onClick={() => setPerms(u)}>Permissions</Button>}
            </span>) },
        ]} />
      )}
      <Modal open={!!temp} onClose={() => setTemp(null)} title={`Password reset — ${temp?.user}`}
        footer={<Button variant="primary" onClick={() => setTemp(null)}>Done — I have recorded it</Button>}>
        {temp && <OnceSecret value={temp.pw} />}
      </Modal>
      {perms && <PermsModal user={perms} onClose={() => setPerms(null)} />}
    </>
  );
}

function PermsModal({ user, onClose }: { user: any; onClose: () => void }) {
  const desc = useQuery({ queryKey: ["permissions"], queryFn: () => get<any[]>("/permissions"), staleTime: Infinity });
  const [sel, setSel] = useState<Set<string>>(new Set(user.extra_permissions));
  const roles = useRoles();
  const fromApi: string[] | undefined = (roles.data ?? []).find((r: any) => r.key === user.role)?.permissions;
  const base = fromApi ?? ROLE_PERMS[user.role];
  const inRole = (p: string) => base === "all" || (base ?? []).includes(p);
  const d = new Map((desc.data ?? []).map((x) => [x.key, x.description]));
  const save = useAct(() => put(`/users/${user.id}/permissions`, { permissions: [...sel] }), { ok: "Special permissions saved", invalidate: ["users"], onDone: onClose });
  return (
    <Modal open onClose={onClose} wide title={`Special permissions — ${user.name}`} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <p className="text-[12px] text-muted">Grants on top of the <b>{user.role_name}</b> role. Permissions already included in the role are shown checked and locked.
        Individual denials (removing a role permission) are not supported — change the role instead.</p>
      <ul className="divide-y divide-line border border-line">
        {GRANTABLE.map((p) => (
          <li key={p} className="px-3 py-1.5 flex items-start gap-3 text-[12.5px]">
            {inRole(p) ? <span className="inline-flex items-center gap-2 text-muted"><input type="checkbox" checked disabled aria-label={p} /> <code>{p}</code> <Badge>role</Badge></span>
              : <Checkbox label={<code>{p}</code>} checked={sel.has(p)} onChange={(v) => { const s = new Set(sel); v ? s.add(p) : s.delete(p); setSel(s); }} />}
            <span className="text-muted flex-1">{d.get(p) ?? ""}</span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function Matrix() {
  const { has } = useAuth();
  const roles = useRoles();
  const desc = useQuery({ queryKey: ["permissions"], queryFn: () => get<any[]>("/permissions"), staleTime: Infinity, enabled: has("permissions.manage") });
  const keys = desc.data?.map((x) => x.key) ?? [...new Set([...Object.values(ROLE_PERMS).flatMap((v) => (v === "all" ? [] : v)), ...GRANTABLE])].sort();
  const d = new Map((desc.data ?? []).map((x) => [x.key, x.description]));
  const rs = roles.data ?? [];
  return (
    <Panel title="Role permission matrix (read-only)" pad={false}>
      <div className="overflow-x-auto">
        <table className="ds">
          <thead><tr><th>Permission</th>{rs.map((r) => <th key={r.key} className="text-center">{r.name}</th>)}</tr></thead>
          <tbody>{keys.map((k) => (
            <tr key={k}>
              <td><code className="text-[12px]">{k}</code>{d.get(k) && <div className="text-[12px] text-muted">{d.get(k)}</div>}</td>
              {rs.map((r) => {
                const p = (r as any).permissions ?? ROLE_PERMS[r.key];
                const on = p === "all" || (p ?? []).includes(k);
                return <td key={r.key} className="text-center">{on ? <Check size={14} className="inline" aria-label="granted" /> : <span className="text-muted">·</span>}</td>;
              })}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="p-2 text-[12px] text-muted">Role definitions are fixed by the application. Individual users can receive additional special permissions from the Accounts tab.</p>
    </Panel>
  );
}
