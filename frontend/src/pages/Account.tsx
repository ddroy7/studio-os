import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { get, patch, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Badge, Button, Checkbox, Field, Input, KV, Page, PageHeader, Panel, Segmented, Spinner, cx, fmtDateTime } from "../components/ui";
import { useDensity, type Density } from "../hooks/useDensity";
import { useAct } from "./admin/shared";

/** Non-critical notification kinds a user may mute (backend services/common.py NONCRITICAL_KINDS). */
const NOTIF_KINDS: { key: string; label: string }[] = [
  { key: "new_message", label: "New chat messages" },
  { key: "new_file", label: "New files in my projects" },
  { key: "upcoming_deadline", label: "Upcoming deadline reminders" },
  { key: "file_transfer_ack", label: "File transfer acknowledgements" },
];
const THEME_KEY = "studioos-theme-pref";

export default function Account() {
  const { me } = useAuth();
  const [sp] = useSearchParams();
  const force = sp.get("force") === "1" || !!me?.user.must_change_password;
  if (!me) return null;
  return (
    <>
      <PageHeader title="My account" subtitle={`${me.user.username} · ${me.user.role_name}`} />
      <Page>
        {force && (
          <div className="border border-warn p-3 text-[13px] flex gap-2 items-start">
            <AlertTriangle size={16} className="text-warn shrink-0 mt-0.5" />
            <div><b>Please set a new password to continue.</b> You signed in with a temporary password. Other pages are unavailable until it is changed.</div>
          </div>
        )}
        <div className="grid lg:grid-cols-2 gap-5 items-start">
          <PasswordPanel force={force} />
          {!force && <Profile />}
        </div>
        {!force && (
          <div className="grid lg:grid-cols-2 gap-5 items-start">
            <Preferences />
            <Sessions />
          </div>
        )}
      </Page>
    </>
  );
}

function Profile() {
  const { me } = useAuth();
  const e = me!.employee;
  return (
    <Panel title="Profile">
      <KV items={[
        ["Name", e?.full_name ?? "—"], ["Preferred name", e?.preferred_name || "—"], ["Designation", e?.designation || "—"],
        ["Username", <code>{me!.user.username}</code>], ["Role", me!.user.role_name],
        ["Permissions", me!.permissions.length ? <span className="flex flex-wrap gap-1">{me!.permissions.map((p) => <Badge key={p}>{p}</Badge>)}</span> : "Standard employee access"],
      ]} />
      {e && <Link to={`/employees/${e.id}`} className="inline-block mt-3 text-[12.5px] underline">Open my employee profile</Link>}
    </Panel>
  );
}

function PasswordPanel({ force }: { force: boolean }) {
  const { refresh } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ current_password: "", new_password: "", confirm: "" });
  const change = useAct(() => post<any>("/auth/password", { current_password: f.current_password, new_password: f.new_password }), {
    ok: (r: any) => `Password changed${r.revoked_sessions ? `; ${r.revoked_sessions} other session(s) signed out` : ""}`,
    invalidate: ["sessions"],
    onDone: async () => {
      setF({ current_password: "", new_password: "", confirm: "" });
      await refresh();
      if (force) nav("/", { replace: true });
    },
  });
  const tooShort = f.new_password.length > 0 && f.new_password.length < 10;
  const mismatch = f.confirm.length > 0 && f.confirm !== f.new_password;
  return (
    <Panel title="Change password">
      <form className="space-y-3 max-w-sm" onSubmit={(e) => { e.preventDefault(); change.mutate(); }}>
        <Field label={force ? "Temporary password" : "Current password"}>
          <Input type="password" autoComplete="current-password" value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} /></Field>
        <Field label="New password" hint={tooShort ? "At least 10 characters" : "At least 10 characters; avoid your username and common words"}>
          <Input type="password" autoComplete="new-password" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} /></Field>
        <Field label="Confirm new password" hint={mismatch ? "Passwords do not match" : undefined}>
          <Input type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
        <Button type="submit" variant="primary" disabled={!f.current_password || f.new_password.length < 10 || f.new_password !== f.confirm || change.isPending}>
          {change.isPending ? "Saving…" : "Change password"}</Button>
        <p className="text-[12.5px] text-muted">Changing your password signs out your other sessions.</p>
      </form>
    </Panel>
  );
}

function Preferences() {
  const { me, refresh } = useAuth();
  const [theme, setTheme] = useState<string>(() => localStorage.getItem(THEME_KEY) ?? me!.user.theme ?? "light");
  const [prefs, setPrefs] = useState<Record<string, boolean>>(() => {
    const p = me!.user.notification_prefs ?? {};
    return Object.fromEntries(NOTIF_KINDS.map((k) => [k.key, p[k.key] !== false]));
  });
  const [density, setDensity] = useDensity();
  const save = useAct(() => {
    // the server stores light|dark; "system" is resolved here and remembered on this device
    const resolved = theme === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme;
    localStorage.setItem(THEME_KEY, theme);
    return patch("/auth/preferences", { theme: resolved, notification_prefs: prefs });
  }, { ok: "Preferences saved", onDone: () => refresh() });
  return (
    <Panel title="Preferences">
      <div className="space-y-4">
        <fieldset>
          <legend className="text-[13px] font-medium mb-1.5">Theme</legend>
          <Segmented ariaLabel="Theme" value={theme as "light" | "dark" | "system"} onChange={setTheme}
            options={[{ key: "light", label: "Light" }, { key: "dark", label: "Dark" }, { key: "system", label: "System" }]} />
          {theme === "system" && <p className="text-[12.5px] text-muted mt-1">Follows this device's setting when saved.</p>}
        </fieldset>
        <fieldset>
          <legend className="text-[13px] font-medium mb-1.5">Display density</legend>
          <Segmented<Density> ariaLabel="Display density" value={density} onChange={setDensity}
            options={[{ key: "comfortable", label: "Comfortable" }, { key: "compact", label: "Compact" }]} />
          <p className="text-[12.5px] text-muted mt-1">Compact shows more table rows on smaller screens. Applies immediately and is remembered on this computer.</p>
        </fieldset>
        <fieldset>
          <legend className="text-[13px] font-medium mb-1.5">Notifications</legend>
          <div className="space-y-1.5">
            {NOTIF_KINDS.map((k) => <div key={k.key}><Checkbox label={k.label} checked={prefs[k.key]} onChange={(v) => setPrefs({ ...prefs, [k.key]: v })} /></div>)}
          </div>
          <p className="text-[12.5px] text-muted mt-1">Approvals, assignments, leave decisions and other critical notices are always delivered.</p>
        </fieldset>
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save preferences</Button>
      </div>
    </Panel>
  );
}

function Sessions() {
  const q = useQuery({ queryKey: ["sessions"], queryFn: () => get<any[]>("/auth/sessions") });
  const revoke = useAct((id: number) => post(`/auth/sessions/${id}/revoke`), { ok: "Session signed out", invalidate: ["sessions"] });
  return (
    <Panel title="Active sessions" pad={false}>
      {q.isLoading ? <div className="p-3"><Spinner /></div> : (
        <ul className="divide-y divide-line">
          {(q.data ?? []).map((s) => (
            <li key={s.id} className="px-3 py-2 flex gap-3 items-center text-[12.5px]">
              <div className="flex-1 min-w-0">
                <div className="truncate" title={s.user_agent}>{s.user_agent || "Unknown browser"}</div>
                <div className="text-[12px] text-muted num">{s.ip || "—"} · signed in {fmtDateTime(s.created_at)} · last seen {fmtDateTime(s.last_seen_at)}</div>
              </div>
              {s.current ? <Badge tone="ok">This session</Badge>
                : <Button size="sm" variant="ghost" disabled={revoke.isPending} onClick={() => revoke.mutate(s.id)}>Sign out</Button>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
