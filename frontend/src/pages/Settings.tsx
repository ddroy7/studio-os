import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Eye, EyeOff, RefreshCw, Upload } from "lucide-react";
import { get, patch, post, upload } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import {
  Badge, Button, Checkbox, Empty, ErrorBox, Field, Input, KV, Page, PageHeader, Panel, Spinner, Tabs, sentence,
} from "../components/ui";
import { ConfirmTextModal, WEEKDAYS, useAct } from "./admin/shared";

type Tab = "company" | "office" | "projects" | "notifications" | "network" | "backup" | "demo" | "diagnostics" | "about";
const TABS: { key: Tab; label: string }[] = [
  { key: "company", label: "Company & branding" }, { key: "office", label: "Office" }, { key: "projects", label: "Projects" },
  { key: "notifications", label: "Notifications" }, { key: "network", label: "Network" }, { key: "backup", label: "Backup schedule" },
  { key: "demo", label: "Demo data" }, { key: "diagnostics", label: "Diagnostics" }, { key: "about", label: "About" },
];

export default function Settings() {
  const [sp, setSp] = useSearchParams();
  const tab = (TABS.some((t) => t.key === sp.get("tab")) ? sp.get("tab") : "company") as Tab;
  const setTab = (t: Tab) => setSp({ tab: t }, { replace: true });
  const q = useQuery({ queryKey: ["settings"], queryFn: () => get<any>("/settings") });
  return (
    <>
      <PageHeader title="Settings" subtitle="Office-wide configuration. Changes are recorded in the activity log." />
      <div className="px-6"><Tabs tabs={TABS} value={tab} onChange={setTab} /></div>
      <Page>
        <ErrorBox error={q.error} />
        {q.isLoading ? <Spinner /> : q.data && (
          <>
            {tab === "company" && <Company s={q.data} />}
            {tab === "office" && <Office s={q.data} />}
            {tab === "projects" && <Projects s={q.data} />}
            {tab === "notifications" && <Notifications s={q.data} />}
            {tab === "network" && <Network s={q.data} />}
            {tab === "backup" && <BackupSchedule s={q.data} />}
            {tab === "demo" && <Demo s={q.data} />}
            {tab === "diagnostics" && <Diagnostics />}
            {tab === "about" && <About s={q.data} />}
          </>
        )}
      </Page>
    </>
  );
}

function useSave(after?: () => void) {
  const { refresh } = useAuth();
  return useAct((values: Record<string, any>) => patch("/settings", { values }), {
    ok: "Settings saved", invalidate: ["settings"], onDone: () => { refresh(); after?.(); },
  });
}

/**
 * Settings section: fields in a responsive two-column grid (use `className="sm:col-span-2"` for full-width rows).
 * `dirty={false}` disables saving (used when inline validation reports a problem).
 */
function Form({ title, subtitle, children, onSave, busy, dirty = true }: {
  title: string; subtitle?: ReactNode; children: ReactNode; onSave: () => void; busy: boolean; dirty?: boolean;
}) {
  return (
    <Panel title={title} subtitle={subtitle}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (dirty && !busy) onSave(); }}>
        <div className="grid sm:grid-cols-2 gap-x-4 gap-y-4 max-w-3xl">{children}</div>
        <div className="mt-5 pt-4 border-t border-line flex items-center gap-3">
          <Button type="submit" variant="primary" loading={busy} disabled={!dirty}>Save changes</Button>
          {!dirty && <span className="text-[12.5px] text-muted">Fix the highlighted fields to save.</span>}
        </div>
      </form>
    </Panel>
  );
}
const Full = ({ children }: { children: ReactNode }) => <div className="sm:col-span-2">{children}</div>;
const inRange = (v: string, lo: number, hi: number) => v.trim() !== "" && !Number.isNaN(Number(v)) && Number(v) >= lo && Number(v) <= hi;

// ---------------------------------------------------------------- company & branding
const HEX = /^#[0-9A-Fa-f]{6}$/;
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} optional error={value && !HEX.test(value) ? "Use a hex colour such as #1F1F1F." : null} hint="Leave empty to use the neutral default.">
      <div className="flex gap-2">
        <input type="color" aria-label={`${label} colour picker`} value={HEX.test(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-9 w-11 border border-line-strong rounded-sm bg-bg p-0.5 shrink-0" />
        <Input value={value} onChange={(e) => onChange(e.target.value)} className="num font-mono" placeholder="#RRGGBB" aria-invalid={(!!value && !HEX.test(value)) || undefined} />
      </div>
    </Field>
  );
}

function Company({ s }: { s: any }) {
  const { refresh } = useAuth();
  const [f, setF] = useState({ company_name: s.company_name, app_name: s.app_name, tagline: s.tagline });
  const [brand, setBrand] = useState({ primary: s.brand?.primary ?? "", accent: s.brand?.accent ?? "", background: s.brand?.background ?? "", surface: s.brand?.surface ?? "" });
  const [logo, setLogo] = useState<File | null>(null);
  const [logoVer, setLogoVer] = useState(Date.now());
  const save = useSave();
  const up = useAct(() => { const fd = new FormData(); fd.append("file", logo!); return upload("/settings/logo", fd); }, {
    ok: "Logo uploaded", invalidate: ["settings"], onDone: () => { setLogo(null); setLogoVer(Date.now()); refresh(); },
  });
  const colorsOk = Object.values(brand).every((v) => !v || HEX.test(v));
  return (
    <div className="space-y-6">
      {!s.brand?.verified && (
        <div className="border border-warn/40 bg-warn-bg rounded-sm p-3 text-[13px] flex gap-2">
          <AlertTriangle size={15} className="text-warn shrink-0 mt-0.5" aria-hidden />
          <div><b>Branding verification pending.</b> The neutral monochrome palette is in use until official logo and colours are confirmed.
            Colours you set here apply in light theme; dark theme stays neutral for legibility.</div>
        </div>
      )}
      <Form title="Company" busy={save.isPending} dirty={!!f.company_name?.trim() && !!f.app_name?.trim()} onSave={() => save.mutate(f)}>
        <Field label="Company name" required error={!f.company_name?.trim() ? "Enter the company name." : null}>
          <Input value={f.company_name ?? ""} onChange={(e) => setF({ ...f, company_name: e.target.value })} aria-invalid={!f.company_name?.trim() || undefined} /></Field>
        <Field label="Application name" required hint="Shown in the browser tab and sidebar" error={!f.app_name?.trim() ? "Enter the application name." : null}>
          <Input value={f.app_name ?? ""} onChange={(e) => setF({ ...f, app_name: e.target.value })} aria-invalid={!f.app_name?.trim() || undefined} /></Field>
        <Full><Field label="Tagline" optional><Input value={f.tagline ?? ""} onChange={(e) => setF({ ...f, tagline: e.target.value })} /></Field></Full>
      </Form>
      <Form title="Brand colours" subtitle="Applied in light theme only" busy={save.isPending} dirty={colorsOk} onSave={() => save.mutate({ brand })}>
        <ColorField label="Primary" value={brand.primary} onChange={(v) => setBrand({ ...brand, primary: v })} />
        <ColorField label="Accent" value={brand.accent} onChange={(v) => setBrand({ ...brand, accent: v })} />
        <ColorField label="Background" value={brand.background} onChange={(v) => setBrand({ ...brand, background: v })} />
        <ColorField label="Surface" value={brand.surface} onChange={(v) => setBrand({ ...brand, surface: v })} />
        <Full>
          <div className="flex gap-3 items-center text-[13px] flex-wrap">
            <span className="text-muted">Preview</span>
            {Object.entries(brand).map(([k, v]) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <span className="inline-block w-6 h-6 border border-line-strong rounded-sm" style={{ background: HEX.test(v) ? v : "transparent" }} aria-hidden />
                <span className="text-[12.5px]">{sentence(k)}{!HEX.test(v) && <span className="text-muted"> (default)</span>}</span>
              </span>
            ))}
          </div>
        </Full>
      </Form>
      <Panel title="Logo" subtitle="PNG, JPG or WebP, under 2 MB">
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-40 h-20 border border-line rounded-sm flex items-center justify-center bg-surface">
            {s.brand?.logo_path ? <img src={`/api/branding/logo?v=${logoVer}`} alt="Current logo" className="max-w-full max-h-full" />
              : <span className="text-muted text-[12.5px]">No logo</span>}
          </div>
          <Field label="Logo file">
            <input type="file" accept=".png,.jpg,.jpeg,.webp" className="block text-[13px] h-9 py-1.5 file:mr-3 file:h-7 file:px-2.5 file:border file:border-line-strong file:rounded-sm file:bg-bg file:text-[13px]"
              onChange={(e) => setLogo(e.target.files?.[0] ?? null)} />
          </Field>
          <Button icon={<Upload size={14} />} disabled={!logo} loading={up.isPending} onClick={() => up.mutate()}>Upload logo</Button>
        </div>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------- office
function Office({ s }: { s: any }) {
  const [f, setF] = useState({
    timezone: s.timezone, currency: s.currency, start: s.work_hours?.start ?? "09:30", end: s.work_hours?.end ?? "18:30",
    weekly: new Set<string>(s.weekly_holidays ?? []), cap: String(s.default_weekly_capacity_hours ?? 40),
  });
  const save = useSave();
  const err = {
    timezone: !f.timezone?.trim() ? "Enter an IANA time zone, e.g. Asia/Dhaka." : null,
    currency: !/^[A-Za-z]{3}$/.test((f.currency ?? "").trim()) ? "Use a 3-letter ISO code, e.g. BDT." : null,
    end: f.start && f.end && f.end <= f.start ? "End time must be after the start time." : null,
    cap: !inRange(f.cap, 1, 80) ? "Use a number of hours between 1 and 80." : null,
  };
  const ok = !Object.values(err).some(Boolean);
  return (
    <Form title="Office" busy={save.isPending} dirty={ok} onSave={() => save.mutate({
      timezone: f.timezone.trim(), currency: f.currency.trim(), work_hours: { start: f.start, end: f.end },
      weekly_holidays: WEEKDAYS.filter((d) => f.weekly.has(d)), default_weekly_capacity_hours: Number(f.cap) || 40,
    })}>
      <Field label="Time zone" required hint="IANA name, e.g. Asia/Dhaka" error={err.timezone}>
        <Input value={f.timezone ?? ""} onChange={(e) => setF({ ...f, timezone: e.target.value })} aria-invalid={!!err.timezone || undefined} /></Field>
      <Field label="Currency" required hint="ISO code, e.g. BDT" error={err.currency}>
        <Input value={f.currency ?? ""} maxLength={3} onChange={(e) => setF({ ...f, currency: e.target.value })} aria-invalid={!!err.currency || undefined} /></Field>
      <Field label="Working hours start" required><Input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
      <Field label="Working hours end" required error={err.end}>
        <Input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} aria-invalid={!!err.end || undefined} /></Field>
      <Field label="Default weekly capacity (hours)" required hint="Planning default for new employees" error={err.cap}>
        <Input type="number" min={1} max={80} value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} aria-invalid={!!err.cap || undefined} /></Field>
      <Full>
        <fieldset>
          <legend className="text-[13px] font-medium mb-1.5">Weekly holidays</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {WEEKDAYS.map((d) => <Checkbox key={d} label={d} checked={f.weekly.has(d)} onChange={(v) => {
              const w = new Set(f.weekly); v ? w.add(d) : w.delete(d); setF({ ...f, weekly: w });
            }} />)}
          </div>
          <p className="text-[12.5px] text-muted mt-1.5">Public holidays are managed under Attendance → Holidays.</p>
        </fieldset>
      </Full>
    </Form>
  );
}

// ---------------------------------------------------------------- projects
function fmtCode(fmt: string): string {
  try {
    const now = new Date().getFullYear();
    return fmt.replace(/\{year\}/g, String(now)).replace(/\{yy\}/g, String(now).slice(2))
      .replace(/\{seq(?::0?(\d+)d)?\}/g, (_m, w) => "1".padStart(Number(w || 1), "0"));
  } catch { return "—"; }
}
function Projects({ s }: { s: any }) {
  const [code, setCode] = useState(s.project_code_format);
  const [dwg, setDwg] = useState(s.drawing_name_pattern);
  const save = useSave();
  const dwgPreview = (dwg ?? "").replace("{project}", fmtCode(code)).replace("{discipline}", "AR").replace("{number}", "101")
    .replace(/\{rev(?::0?(\d+)d)?\}/, (_m: string, w: string) => "3".padStart(Number(w || 1), "0"));
  return (
    <Form title="Projects and drawings" subtitle="Naming rules apply to new records only" busy={save.isPending} dirty={!!code?.trim() && !!dwg?.trim()}
      onSave={() => save.mutate({ project_code_format: code, drawing_name_pattern: dwg })}>
      <div className="space-y-1.5">
        <Field label="Project code format" required hint="Placeholders: {year}, {yy}, {seq:03d}. Applies to new projects only."
          error={!code?.trim() ? "Enter a code format." : null}>
          <Input value={code ?? ""} onChange={(e) => setCode(e.target.value)} className="num font-mono" aria-invalid={!code?.trim() || undefined} /></Field>
        <div className="text-[12.5px] text-muted">Example: <code className="text-ink">{fmtCode(code ?? "")}</code></div>
      </div>
      <div className="space-y-1.5">
        <Field label="Drawing naming pattern" required hint="Placeholders: {project}, {discipline}, {number}, {rev:02d}"
          error={!dwg?.trim() ? "Enter a naming pattern." : null}>
          <Input value={dwg ?? ""} onChange={(e) => setDwg(e.target.value)} className="num font-mono" aria-invalid={!dwg?.trim() || undefined} /></Field>
        <div className="text-[12.5px] text-muted">Example: <code className="text-ink">{dwgPreview}</code></div>
      </div>
    </Form>
  );
}

// ---------------------------------------------------------------- notifications
function Notifications({ s }: { s: any }) {
  const [warn, setWarn] = useState(String(s.deadline_warning_days ?? 2));
  const [ret, setRet] = useState(String(s.message_retention_days ?? 0));
  const save = useSave();
  return (
    <Form title="Notifications and retention" subtitle="Each person chooses which non-critical notifications they receive in My account → Preferences."
      busy={save.isPending} dirty={inRange(warn, 0, 30) && inRange(ret, 0, 100000)}
      onSave={() => save.mutate({ deadline_warning_days: Number(warn) || 0, message_retention_days: Number(ret) || 0 })}>
      <Field label="Deadline warning (days before)" required hint="When upcoming-deadline reminders are sent"
        error={!inRange(warn, 0, 30) ? "Use a number of days between 0 and 30." : null}>
        <Input type="number" min={0} max={30} value={warn} onChange={(e) => setWarn(e.target.value)} aria-invalid={!inRange(warn, 0, 30) || undefined} /></Field>
      <Field label="Message retention (days)" required hint="0 = keep messages indefinitely"
        error={!inRange(ret, 0, 100000) ? "Use 0 or a positive number of days." : null}>
        <Input type="number" min={0} value={ret} onChange={(e) => setRet(e.target.value)} aria-invalid={!inRange(ret, 0, 100000) || undefined} /></Field>
    </Form>
  );
}

// ---------------------------------------------------------------- network
function Network({ s }: { s: any }) {
  const srv = s.server ?? {};
  const [lan, setLan] = useState<boolean>(!!srv.lan_enabled);
  const [port, setPort] = useState(String(srv.port ?? ""));
  const [ack, setAck] = useState(false);
  const [typed, setTyped] = useState("");
  const [res, setRes] = useState<any>(null);
  const PHRASE = "ENABLE LAN";
  const save = useAct(() => post("/settings/network", { lan_enabled: lan, port: Number(port) || null, confirm: lan ? ack : false }), {
    ok: "Network setting saved — restart required", invalidate: ["settings"], onDone: (r: any) => setRes(r),
  });
  const needsConfirm = lan && !srv.lan_enabled;
  const changed = lan !== !!srv.lan_enabled || String(srv.port) !== port;
  const portErr = port.trim() !== "" && !inRange(port, 1024, 65535) ? "Use a port between 1024 and 65535." : null;
  return (
    <div className="space-y-6">
      <Panel title="Current server">
        <KV items={[
          ["Listening on", <code>{srv.bind_host}:{srv.port}</code>],
          ["Access", srv.lan_enabled ? <Badge tone="warn">Office network (LAN)</Badge> : <Badge tone="muted">This computer only (localhost)</Badge>],
          ["Local URL", <code>http://localhost:{srv.port}</code>],
          ["LAN addresses", (srv.lan_addresses ?? []).length ? (srv.lan_addresses as string[]).map((a) => <code key={a} className="mr-2">{a}</code>) : "—"],
          ["HTTPS", srv.https ? "Yes" : "No"],
          ["Session length", srv.session_hours ? `${srv.session_hours} h` : "—"],
          ["Max upload", srv.max_upload_mb ? `${srv.max_upload_mb} MB` : "—"],
        ]} />
      </Panel>
      <Panel title="Office network access">
        <div className="space-y-4 max-w-3xl">
          <p className="text-[13.5px]">By default the server only accepts connections from this computer. Enable LAN access so colleagues on the
            office network can connect. Never expose this server directly to the internet.</p>
          <Checkbox label="Allow access from the office network (LAN)" checked={lan} onChange={(v) => { setLan(v); setRes(null); }} />
          <Field label="Port" optional hint="1024 – 65535" className="max-w-[200px]" error={portErr}>
            <Input type="number" min={1024} max={65535} value={port} onChange={(e) => setPort(e.target.value)} aria-invalid={!!portErr || undefined} /></Field>
          {needsConfirm && (
            <div className="border border-warn/40 bg-warn-bg rounded-sm p-3 space-y-3">
              <Checkbox label="I confirm this server is on a private office network and is not exposed to the internet." checked={ack} onChange={setAck} />
              <Field label={`Type ${PHRASE} to confirm`} required className="max-w-sm"><Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></Field>
            </div>
          )}
          <div className="pt-1">
            <Button variant="primary" disabled={!changed || !!portErr || (needsConfirm && (!ack || typed !== PHRASE))} loading={save.isPending} onClick={() => save.mutate()}>Save network setting</Button>
          </div>
          {res && (
            <div role="status" className="border border-line-strong rounded-sm p-3 text-[13px] space-y-1">
              <div className="font-semibold flex items-center gap-1.5"><RefreshCw size={14} aria-hidden /> Restart Studio OS for this to take effect.</div>
              {(res.urls ?? []).length > 0 && <div>After restart, colleagues can connect at: {res.urls.map((u: string) => <code key={u} className="mr-2">{u}</code>)}</div>}
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------- backup schedule
function BackupSchedule({ s }: { s: any }) {
  const b = s.backup ?? {};
  const [f, setF] = useState({ daily_enabled: !!b.daily_enabled, daily_time: b.daily_time ?? "02:00", keep: String(b.keep ?? 14) });
  const save = useSave();
  return (
    <Form title="Automatic backups" busy={save.isPending} dirty={inRange(f.keep, 1, 365) && !!f.daily_time}
      onSave={() => save.mutate({ backup: { ...b, daily_enabled: f.daily_enabled, daily_time: f.daily_time, keep: Number(f.keep) || 1 } })}>
      <Full><Checkbox label="Create a database backup every day" checked={f.daily_enabled} onChange={(v) => setF({ ...f, daily_enabled: v })} /></Full>
      <Field label="Time of day" required error={!f.daily_time ? "Choose a time." : null}>
        <Input type="time" value={f.daily_time} onChange={(e) => setF({ ...f, daily_time: e.target.value })} /></Field>
      <Field label="Keep last N scheduled backups" required error={!inRange(f.keep, 1, 365) ? "Use a number between 1 and 365." : null}>
        <Input type="number" min={1} max={365} value={f.keep} onChange={(e) => setF({ ...f, keep: e.target.value })} aria-invalid={!inRange(f.keep, 1, 365) || undefined} /></Field>
      <Full><KV items={[["Last daily backup", b.last_daily || "—"], ["Backup folder", <code className="break-all">{s.server?.backup_dir}</code>]]} /></Full>
    </Form>
  );
}

// ---------------------------------------------------------------- demo data
function Demo({ s }: { s: any }) {
  const { has, refresh } = useAuth();
  const allowed = has("demo.manage");
  const q = useQuery({ queryKey: ["demo-status"], queryFn: () => get<any>("/demo/status"), enabled: allowed });
  const [show, setShow] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removed, setRemoved] = useState<any>(null);
  const remove = useAct(() => post("/demo/remove", { confirm_text: "REMOVE DEMO DATA" }), {
    ok: "Demo data removed", invalidate: ["demo-status", "settings"], onDone: (r) => { setRemoved(r); setConfirmRemove(false); refresh(); },
  });
  const load = useAct(() => post("/demo/load"), { ok: "Demo data loaded", invalidate: ["demo-status", "settings"], onDone: () => refresh() });
  if (!allowed) return <Panel title="Demo data"><p className="text-[13.5px]">Demo mode: <b>{s.demo_mode ? "on" : "off"}</b>. Managing demo data requires a Super Administrator.</p></Panel>;
  if (q.isLoading) return <Spinner />;
  const d = q.data ?? {};
  const creds: any[] = d.credentials ?? [];
  return (
    <div className="space-y-6">
      <Panel title="Demo data status" subtitle={<>Demo mode is <b className="text-ink">{d.demo_mode ? "on" : "off"}</b>. Demo records are fictional and clearly marked.</>}>
        {d.counts ? (
          <dl aria-label="Demo records by type" className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
            {Object.entries(d.counts).map(([k, v]) => (
              <div key={k} className="border border-line rounded-sm px-3 h-10 flex items-center justify-between gap-3 text-[13.5px]">
                <dt className="text-muted truncate">{sentence(k)}</dt><dd className="num font-semibold">{String(v)}</dd>
              </div>
            ))}
          </dl>
        ) : <span className="text-muted text-[13px]">No demo record counts reported.</span>}
      </Panel>
      {creds.length > 0 && (
        <Panel title="Demo accounts" pad={false} actions={<Button size="sm" variant="ghost" aria-pressed={show} icon={show ? <EyeOff size={14} /> : <Eye size={14} />} onClick={() => setShow(!show)}>{show ? "Hide passwords" : "Show passwords"}</Button>}>
          <div className="overflow-x-auto">
            <table className="ds"><thead><tr><th>Username</th><th>Role</th><th>Designation</th><th>Password</th></tr></thead>
              <tbody>{creds.map((c) => <tr key={c.username}><td><code>{c.username}</code></td><td>{c.role}</td><td>{c.designation}</td>
                <td><code>{show ? c.password : "••••••••"}</code></td></tr>)}</tbody></table>
          </div>
        </Panel>
      )}
      {d.demo_mode ? (
        <Panel title="Remove demo data">
          <p className="text-[13.5px] mb-4 max-w-3xl">Deletes every demo user, project, task, client, file index entry and related record. A backup is created first. Your own account is kept.</p>
          <Button variant="danger" onClick={() => setConfirmRemove(true)}>Remove demo data…</Button>
          {removed && <div role="status" className="mt-3 text-[13px] flex items-center gap-1.5"><CheckCircle2 size={14} className="text-ok" aria-hidden />Removed. Safety backup: <code className="break-all">{removed.backup}</code></div>}
        </Panel>
      ) : (
        <Panel title="Load demo data">
          <p className="text-[13.5px] mb-4">{d.pack
            ? <>Loads the demo pack <b>{d.pack.name}</b> ({d.pack.projects} projects, {d.pack.people} sample people). {d.pack.description}</>
            : "Adds fictional demonstration records for training or evaluation."}</p>
          <Button loading={load.isPending} onClick={() => confirm("Load demonstration data into this installation?") && load.mutate()}>Load demo data</Button>
        </Panel>
      )}
      <ConfirmTextModal open={confirmRemove} onClose={() => setConfirmRemove(false)} title="Remove demo data" phrase="REMOVE DEMO DATA"
        confirmLabel="Remove demo data" busy={remove.isPending} onConfirm={() => remove.mutate()}
        warning={<><p className="font-semibold text-danger">All demo records will be permanently removed.</p>
          <p>Any real work recorded inside demo projects will be removed with them. A pre-removal backup is created automatically.</p></>} />
    </div>
  );
}

// ---------------------------------------------------------------- diagnostics / about
function Diagnostics() {
  const q = useQuery({ queryKey: ["diagnostics"], queryFn: () => get<any>("/diagnostics") });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  return (
    <div className="space-y-6">
      <Panel title="System" actions={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} className={q.isFetching ? "animate-spin" : undefined} />} disabled={q.isFetching} onClick={() => q.refetch()}>Refresh</Button>}>
        <KV items={[
          ["Version", d.version], ["Python", d.python], ["Platform", d.platform], ["Bind", <code>{d.bind}</code>],
          ["LAN enabled", d.lan_enabled ? "Yes" : "No"], ["Data folder", <code className="break-all">{d.data_dir}</code>],
          ["Database", <code className="break-all">{d.database}</code>], ["Database size", `${d.db_size_mb} MB`],
          ["Schema", <span>{d.schema_revision} {d.schema_revision === d.schema_head ? <Badge tone="ok">Current</Badge> : <Badge tone="warn">Head {d.schema_head}</Badge>}</span>],
          ["Integrity check", d.integrity_check === "ok" ? <Badge tone="ok">OK</Badge> : <Badge tone="danger">{sentence(String(d.integrity_check))}</Badge>],
          ["Journal mode", d.journal_mode], ["Users", d.users], ["Online now", d.online_users],
        ]} />
      </Panel>
      <Panel title="Storage roots" pad={false}>
        {(d.storage_roots ?? []).length === 0 ? <div className="p-4"><Empty>No storage roots registered.</Empty></div> : (
          <div className="overflow-x-auto">
            <table className="ds"><thead><tr><th>Name</th><th>Status</th><th className="text-right">Files</th></tr></thead>
              <tbody>{d.storage_roots.map((r: any) => <tr key={r.name}><td>{r.name}</td><td><Badge tone={r.status === "online" ? "ok" : "danger"}>{sentence(r.status)}</Badge></td><td className="num text-right">{r.files}</td></tr>)}</tbody></table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function About({ s }: { s: any }) {
  const { me } = useAuth();
  const h = useQuery({ queryKey: ["health"], queryFn: () => get<any>("/health") });
  const [now, setNow] = useState("");
  useEffect(() => setNow(new Date().toLocaleString("en-GB", { timeZone: s.timezone || "Asia/Dhaka" })), [s.timezone]);
  return (
    <Panel title="About">
      <KV items={[
        ["Application", s.app_name], ["Company", s.company_name], ["Version", me?.version ?? h.data?.version],
        ["Server status", h.data?.status ?? "…"], ["Schema", h.data?.schema ?? "…"], ["Install mode", s.install_mode || "—"],
        ["Office time", now],
      ]} />
      <p className="text-[12.5px] text-muted mt-4">Local-first office management. Data stays on this server; no cloud services, no activity monitoring.</p>
    </Panel>
  );
}
