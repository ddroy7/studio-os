import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, Eye, EyeOff, RefreshCw, Upload } from "lucide-react";
import { get, patch, post, upload } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import {
  Badge, Button, Checkbox, Empty, ErrorBox, Field, Input, KV, Page, PageHeader, Panel, Spinner, Tabs,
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

function Form({ title, children, onSave, busy, dirty = true }: { title: string; children: ReactNode; onSave: () => void; busy: boolean; dirty?: boolean }) {
  return (
    <Panel title={title}>
      <div className="space-y-3 max-w-2xl">{children}</div>
      <div className="mt-4"><Button variant="primary" disabled={busy || !dirty} onClick={onSave}>{busy ? "Saving…" : "Save"}</Button></div>
    </Panel>
  );
}

// ---------------------------------------------------------------- company & branding
const HEX = /^#[0-9A-Fa-f]{6}$/;
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} hint={value && !HEX.test(value) ? "Use #RRGGBB" : undefined}>
      <div className="flex gap-2">
        <input type="color" aria-label={`${label} picker`} value={HEX.test(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-8 w-10 border border-line-strong bg-bg p-0.5" />
        <Input value={value} onChange={(e) => onChange(e.target.value)} className="num" />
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
    <div className="space-y-5">
      {!s.brand?.verified && (
        <div className="border border-warn p-3 text-[12.5px] flex gap-2">
          <AlertTriangle size={15} className="text-warn shrink-0 mt-0.5" />
          <div><b>Branding verification pending.</b> The neutral monochrome palette is in use until official logo and colours are confirmed.
            Colours you set here apply in light theme; dark theme stays neutral for legibility.</div>
        </div>
      )}
      <Form title="Company" busy={save.isPending} onSave={() => save.mutate(f)}>
        <Field label="Company name"><Input value={f.company_name} onChange={(e) => setF({ ...f, company_name: e.target.value })} /></Field>
        <Field label="Application name" hint="Shown in the browser tab and sidebar"><Input value={f.app_name} onChange={(e) => setF({ ...f, app_name: e.target.value })} /></Field>
        <Field label="Tagline"><Input value={f.tagline} onChange={(e) => setF({ ...f, tagline: e.target.value })} /></Field>
      </Form>
      <Form title="Brand colours" busy={save.isPending} dirty={colorsOk} onSave={() => save.mutate({ brand })}>
        <div className="grid sm:grid-cols-2 gap-3">
          <ColorField label="Primary" value={brand.primary} onChange={(v) => setBrand({ ...brand, primary: v })} />
          <ColorField label="Accent" value={brand.accent} onChange={(v) => setBrand({ ...brand, accent: v })} />
          <ColorField label="Background" value={brand.background} onChange={(v) => setBrand({ ...brand, background: v })} />
          <ColorField label="Surface" value={brand.surface} onChange={(v) => setBrand({ ...brand, surface: v })} />
        </div>
        <div className="flex gap-2 items-center text-[12px]">
          Preview: {Object.entries(brand).map(([k, v]) => <span key={k} title={k} className="inline-block w-6 h-6 border border-line-strong" style={{ background: HEX.test(v) ? v : "transparent" }} />)}
        </div>
      </Form>
      <Panel title="Logo">
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-40 h-20 border border-line flex items-center justify-center bg-surface">
            {s.brand?.logo_path ? <img src={`/api/branding/logo?v=${logoVer}`} alt="Current logo" className="max-w-full max-h-full" />
              : <span className="text-muted text-[11px]">No logo</span>}
          </div>
          <Field label="Upload logo" hint="PNG, JPG or WebP, under 2 MB">
            <input type="file" accept=".png,.jpg,.jpeg,.webp" className="text-[12px]" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} />
          </Field>
          <Button icon={<Upload size={13} />} disabled={!logo || up.isPending} onClick={() => up.mutate()}>Upload</Button>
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
  return (
    <Form title="Office" busy={save.isPending} onSave={() => save.mutate({
      timezone: f.timezone.trim(), currency: f.currency.trim(), work_hours: { start: f.start, end: f.end },
      weekly_holidays: WEEKDAYS.filter((d) => f.weekly.has(d)), default_weekly_capacity_hours: Number(f.cap) || 40,
    })}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Time zone" hint="IANA name, e.g. Asia/Dhaka"><Input value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })} /></Field>
        <Field label="Currency" hint="ISO code, e.g. BDT"><Input value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} /></Field>
        <Field label="Working hours start"><Input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
        <Field label="Working hours end"><Input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
        <Field label="Default weekly capacity (hours)" hint="Planning default for new employees"><Input type="number" min={1} max={80} value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} /></Field>
      </div>
      <fieldset>
        <legend className="label-caps mb-1">Weekly holidays</legend>
        <div className="flex flex-wrap gap-4">
          {WEEKDAYS.map((d) => <Checkbox key={d} label={d} checked={f.weekly.has(d)} onChange={(v) => {
            const w = new Set(f.weekly); v ? w.add(d) : w.delete(d); setF({ ...f, weekly: w });
          }} />)}
        </div>
      </fieldset>
      <p className="text-[11.5px] text-muted">Public holidays are managed under Attendance → Holidays.</p>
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
  const dwgPreview = dwg.replace("{project}", fmtCode(code)).replace("{discipline}", "AR").replace("{number}", "101")
    .replace(/\{rev(?::0?(\d+)d)?\}/, (_m: string, w: string) => "3".padStart(Number(w || 1), "0"));
  return (
    <Form title="Projects & drawings" busy={save.isPending} onSave={() => save.mutate({ project_code_format: code, drawing_name_pattern: dwg })}>
      <Field label="Project code format" hint="Placeholders: {year}, {yy}, {seq:03d}. Applies to new projects only.">
        <Input value={code} onChange={(e) => setCode(e.target.value)} className="num" /></Field>
      <div className="text-[12px]">Example: <code>{fmtCode(code)}</code></div>
      <Field label="Drawing naming pattern" hint="Placeholders: {project}, {discipline}, {number}, {rev:02d}">
        <Input value={dwg} onChange={(e) => setDwg(e.target.value)} className="num" /></Field>
      <div className="text-[12px]">Example: <code>{dwgPreview}</code></div>
    </Form>
  );
}

// ---------------------------------------------------------------- notifications
function Notifications({ s }: { s: any }) {
  const [warn, setWarn] = useState(String(s.deadline_warning_days ?? 2));
  const [ret, setRet] = useState(String(s.message_retention_days ?? 0));
  const save = useSave();
  return (
    <Form title="Notifications & retention" busy={save.isPending} onSave={() => save.mutate({ deadline_warning_days: Number(warn) || 0, message_retention_days: Number(ret) || 0 })}>
      <Field label="Deadline warning (days before)" hint="When upcoming-deadline reminders are sent"><Input type="number" min={0} max={30} value={warn} onChange={(e) => setWarn(e.target.value)} /></Field>
      <Field label="Message retention (days)" hint="0 = keep messages indefinitely"><Input type="number" min={0} value={ret} onChange={(e) => setRet(e.target.value)} /></Field>
      <p className="text-[11.5px] text-muted">Each person chooses which non-critical notifications they receive in My account → Preferences.</p>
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
  return (
    <div className="space-y-5">
      <Panel title="Current server">
        <KV items={[
          ["Listening on", <code>{srv.bind_host}:{srv.port}</code>],
          ["Access", srv.lan_enabled ? <Badge tone="warn">Office network (LAN)</Badge> : <Badge tone="ok">This computer only (localhost)</Badge>],
          ["Local URL", <code>http://localhost:{srv.port}</code>],
          ["LAN addresses", (srv.lan_addresses ?? []).length ? (srv.lan_addresses as string[]).map((a) => <code key={a} className="mr-2">{a}</code>) : "—"],
          ["HTTPS", srv.https ? "Yes" : "No"],
          ["Session length", srv.session_hours ? `${srv.session_hours} h` : "—"],
          ["Max upload", srv.max_upload_mb ? `${srv.max_upload_mb} MB` : "—"],
        ]} />
      </Panel>
      <Panel title="Office network access">
        <div className="space-y-3 max-w-2xl">
          <p className="text-[12.5px]">By default the server only accepts connections from this computer. Enable LAN access so colleagues on the
            office network can connect. Never expose this server directly to the internet.</p>
          <Checkbox label="Allow access from the office network (LAN)" checked={lan} onChange={(v) => { setLan(v); setRes(null); }} />
          <Field label="Port" hint="1024 – 65535" className="w-40"><Input type="number" value={port} onChange={(e) => setPort(e.target.value)} /></Field>
          {needsConfirm && (
            <div className="border border-warn p-3 space-y-2">
              <Checkbox label="I confirm this server is on a private office network and is not exposed to the internet." checked={ack} onChange={setAck} />
              <Field label={`Type ${PHRASE} to confirm`}><Input value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
            </div>
          )}
          <Button variant="primary" disabled={!changed || save.isPending || (needsConfirm && (!ack || typed !== PHRASE))} onClick={() => save.mutate()}>Save network setting</Button>
          {res && (
            <div className="border border-line-strong p-3 text-[12.5px] space-y-1">
              <div className="font-semibold flex items-center gap-1"><RefreshCw size={13} /> Restart Dialogue Studio OS for this to take effect.</div>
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
    <Form title="Automatic backups" busy={save.isPending} onSave={() => save.mutate({ backup: { ...b, daily_enabled: f.daily_enabled, daily_time: f.daily_time, keep: Number(f.keep) || 1 } })}>
      <Checkbox label="Create a database backup every day" checked={f.daily_enabled} onChange={(v) => setF({ ...f, daily_enabled: v })} />
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Time of day"><Input type="time" value={f.daily_time} onChange={(e) => setF({ ...f, daily_time: e.target.value })} /></Field>
        <Field label="Keep last N scheduled backups"><Input type="number" min={1} max={365} value={f.keep} onChange={(e) => setF({ ...f, keep: e.target.value })} /></Field>
      </div>
      <KV items={[["Last daily backup", b.last_daily || "—"], ["Backup folder", <code className="break-all">{s.server?.backup_dir}</code>]]} />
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
  if (!allowed) return <Panel title="Demo data"><p className="text-[12.5px]">Demo mode: <b>{s.demo_mode ? "on" : "off"}</b>. Managing demo data requires a Super Administrator.</p></Panel>;
  if (q.isLoading) return <Spinner />;
  const d = q.data ?? {};
  const creds: any[] = d.credentials ?? [];
  return (
    <div className="space-y-5">
      <Panel title="Demo data status">
        <p className="text-[12.5px] mb-3">Demo mode is <b>{d.demo_mode ? "ON" : "OFF"}</b>. Demo records are fictional and clearly marked.</p>
        {d.counts && <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[12px]">
          {Object.entries(d.counts).map(([k, v]) => <div key={k} className="border border-line px-2 py-1 flex justify-between"><span>{k.replace(/_/g, " ")}</span><b className="num">{String(v)}</b></div>)}
        </div>}
      </Panel>
      {creds.length > 0 && (
        <Panel title="Demo accounts" actions={<Button size="sm" variant="ghost" icon={show ? <EyeOff size={13} /> : <Eye size={13} />} onClick={() => setShow(!show)}>{show ? "Hide passwords" : "Show passwords"}</Button>}>
          <table className="ds"><thead><tr><th>Username</th><th>Role</th><th>Designation</th><th>Password</th></tr></thead>
            <tbody>{creds.map((c) => <tr key={c.username}><td><code>{c.username}</code></td><td>{c.role}</td><td>{c.designation}</td>
              <td><code>{show ? c.password : "••••••••"}</code></td></tr>)}</tbody></table>
        </Panel>
      )}
      {d.demo_mode ? (
        <Panel title="Remove demo data">
          <p className="text-[12.5px] mb-3">Deletes every demo user, project, task, client, file index entry and related record. A backup is created first. Your own account is kept.</p>
          <Button variant="danger" onClick={() => setConfirmRemove(true)}>Remove demo data…</Button>
          {removed && <div className="mt-3 text-[12px]">Removed. Safety backup: <code className="break-all">{removed.backup}</code></div>}
        </Panel>
      ) : (
        <Panel title="Load demo data">
          <p className="text-[12.5px] mb-3">Adds fictional demonstration records for training or evaluation.</p>
          <Button disabled={load.isPending} onClick={() => confirm("Load demonstration data into this installation?") && load.mutate()}>Load demo data</Button>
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
    <div className="space-y-5">
      <Panel title="System" actions={<Button size="sm" variant="ghost" icon={<RefreshCw size={13} />} onClick={() => q.refetch()}>Refresh</Button>}>
        <KV items={[
          ["Version", d.version], ["Python", d.python], ["Platform", d.platform], ["Bind", <code>{d.bind}</code>],
          ["LAN enabled", d.lan_enabled ? "Yes" : "No"], ["Data folder", <code className="break-all">{d.data_dir}</code>],
          ["Database", <code className="break-all">{d.database}</code>], ["Database size", `${d.db_size_mb} MB`],
          ["Schema", <span>{d.schema_revision} {d.schema_revision === d.schema_head ? <Badge tone="ok">current</Badge> : <Badge tone="warn">head {d.schema_head}</Badge>}</span>],
          ["Integrity check", d.integrity_check === "ok" ? <Badge tone="ok">ok</Badge> : <Badge tone="danger">{d.integrity_check}</Badge>],
          ["Journal mode", d.journal_mode], ["Users", d.users], ["Online now", d.online_users],
        ]} />
      </Panel>
      <Panel title="Storage roots" pad={false}>
        {(d.storage_roots ?? []).length === 0 ? <div className="p-3"><Empty>No storage roots registered.</Empty></div> : (
          <table className="ds"><thead><tr><th>Name</th><th>Status</th><th className="text-right">Files</th></tr></thead>
            <tbody>{d.storage_roots.map((r: any) => <tr key={r.name}><td>{r.name}</td><td><Badge tone={r.status === "online" ? "ok" : "danger"}>{r.status}</Badge></td><td className="num text-right">{r.files}</td></tr>)}</tbody></table>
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
      <p className="text-[11.5px] text-muted mt-3">Local-first office management. Data stays on this server; no cloud services, no activity monitoring.</p>
    </Panel>
  );
}
