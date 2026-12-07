import { useEffect, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { api, errMsg } from "../services/api";
import { Button, Checkbox, Field, Input, KV, cx } from "../components/ui";
import { BrandBlock, useBranding } from "./Login";

const STEPS = ["Welcome", "Installation mode", "Administrator", "Data storage", "Project files", "Network", "Finish"];

export default function Setup() {
  const { refresh } = useAuth();
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<any>(null);
  const [mode, setMode] = useState<"demo" | "server">("server");
  const [company, setCompany] = useState("");
  const branding = useBranding();
  const [admin, setAdmin] = useState({ full_name: "", username: "", password: "", confirm: "" });
  const [backupDir, setBackupDir] = useState("");
  const [folders, setFolders] = useState<string[]>([""]);
  const [lan, setLan] = useState(false);
  const [lanConfirm, setLanConfirm] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);

  useEffect(() => { api("/setup/status").then((st: any) => { setStatus(st); if (st?.demo_pack) setMode("demo"); }); }, []);
  // A branded build pre-fills its company name (still editable here and later in Settings).
  useEffect(() => { if (branding?.edition && branding.company_name) setCompany((c) => c || branding.company_name); }, [branding]);
  const appName = branding?.app_name || "Studio OS";

  const pwOk = admin.password.length >= 10 && admin.password === admin.confirm;
  const canNext = [company.trim().length > 0, true, !!admin.full_name && admin.username.length >= 3 && pwOk, true, true, !lan || lanConfirm, true][step];

  const finish = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api("/setup/complete", { method: "POST", body: {
        install_mode: mode, company_name: company.trim(), admin: { full_name: admin.full_name, username: admin.username, password: admin.password },
        backup_dir: backupDir, project_folders: folders.filter((f) => f.trim()), lan_enabled: lan, lan_confirmed: lan && lanConfirm } });
      setResult(r);
      setStep(6);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-full grid md:grid-cols-[340px_1fr]">
      <aside className="bg-[#1f1f1f] text-white p-8 space-y-8" style={branding?.primary ? { backgroundColor: branding.primary } : undefined}>
        <BrandBlock dark branding={branding} />
        <ol className="space-y-1.5 text-[12.5px]">
          {STEPS.map((s, i) => (
            <li key={s} className={cx("flex gap-2", i === step ? "text-white font-semibold" : "text-white/50")}>
              <span className="w-5 num">{String(i + 1).padStart(2, "0")}</span>{s}
            </li>
          ))}
        </ol>
      </aside>
      <main className="p-10 max-w-2xl">
        <div className="text-[13px] text-muted mb-1">First-run setup · step {step + 1} of {STEPS.length}</div>
        <h1 className="text-[22px] font-semibold mb-6">{STEPS[step]}</h1>

        {step === 0 && (
          <div className="space-y-3 text-[13px]">
            <p>Welcome to <b>{appName}</b> — the local office system for projects, people, files and communication.</p>
            <p className="text-muted">Everything runs on this computer. No cloud service, paid API or internet connection is needed for daily use.
              Existing project files are indexed in place and never moved, renamed or modified.</p>
            {status && <KV items={[["Version", status.version], ["Data folder", <code key="d">{status.data_dir}</code>],
              ["Database", <code key="db">{status.database_path}</code>]]} />}
            <div className="max-w-md pt-2">
              <Field label="Company or studio name" required hint="Shown on the sign-in page, sidebar and reports. You can change it, the colours and the logo later in Settings.">
                <Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="e.g. Your Studio Ltd." />
              </Field>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="grid gap-3">
            {([["server", "Main office server", "Start with an empty database for real office records. Recommended for production."],
              ["demo", "Local demonstration", status?.demo_pack
                ? `Loads the included demo pack "${status.demo_pack.name}" (${status.demo_pack.projects} projects, ${status.demo_pack.people} sample people). ${status.demo_pack.description} Remove it later in Settings.`
                : "Loads clearly marked fictional demo people, projects and files. Remove them later in Settings."]] as const)
              .map(([k, t, d]) => (
                <button key={k} onClick={() => setMode(k)} className={cx("text-left border p-4", mode === k ? "border-primary bg-surface" : "border-line hover:bg-surface")}>
                  <div className="font-semibold">{t}</div><div className="text-muted text-[12px] mt-1">{d}</div>
                </button>
              ))}
          </div>
        )}

        {step === 2 && (
          <div className="grid gap-3 max-w-md">
            <Field label="Full name"><Input value={admin.full_name} onChange={(e) => setAdmin({ ...admin, full_name: e.target.value })} /></Field>
            <Field label="Username" hint="Lowercase letters, digits, dot, dash or underscore."><Input value={admin.username} onChange={(e) => setAdmin({ ...admin, username: e.target.value.toLowerCase() })} /></Field>
            <Field label="Password" hint="At least 10 characters, mixing letters, digits or symbols. There is no default password."><Input type="password" autoComplete="new-password" value={admin.password} onChange={(e) => setAdmin({ ...admin, password: e.target.value })} /></Field>
            <Field label="Confirm password"><Input type="password" autoComplete="new-password" value={admin.confirm} onChange={(e) => setAdmin({ ...admin, confirm: e.target.value })} /></Field>
            {admin.confirm && admin.password !== admin.confirm && <div className="text-danger text-[12px]">Passwords do not match.</div>}
          </div>
        )}

        {step === 3 && status && (
          <div className="space-y-4 max-w-lg">
            <KV items={[["Application data", <code key="a">{status.data_dir}</code>], ["Database", <code key="b">{status.database_path}</code>]]} />
            <p className="text-[12px] text-muted">The data and database location are chosen by the installer (default <code>C:\ProgramData\StudioOS</code> on Windows).
              To use another drive, reinstall choosing a different data folder, or follow docs/INSTALLATION.md.</p>
            <Field label="Backup folder (optional)" hint={`Default: ${status.backup_dir}. Prefer another drive or a NAS folder.`}>
              <Input placeholder={status.backup_dir} value={backupDir} onChange={(e) => setBackupDir(e.target.value)} />
            </Field>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-3 max-w-lg">
            <p className="text-[13px]">Add existing project folders that the server computer can reach — for example <code>D:\Projects</code> or <code>\\OFFICE-SERVER\Projects</code>.
              These are examples only. Files are indexed read-only; nothing is copied, renamed or modified. You can skip this and add folders later in Storage Management.</p>
            {folders.map((f, i) => (
              <div key={i} className="flex gap-2">
                <Input placeholder="Full folder path" value={f} onChange={(e) => setFolders(folders.map((x, j) => (j === i ? e.target.value : x)))} />
                <Button onClick={() => setFolders(folders.filter((_, j) => j !== i))} disabled={folders.length === 1}>Remove</Button>
              </div>
            ))}
            <Button size="sm" onClick={() => setFolders([...folders, ""])}>Add another folder</Button>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-3 max-w-lg text-[13px]">
            <Checkbox label="This computer only (localhost) — recommended to start" checked={!lan} onChange={(v) => setLan(!v)} />
            <Checkbox label="Allow access from the office network (LAN)" checked={lan} onChange={setLan} />
            {lan && (
              <div className="border border-warn p-3 space-y-2">
                <p>Other office computers will reach the server at:</p>
                <ul className="font-mono text-[12px]">{(status?.lan_addresses ?? []).map((a: string) => <li key={a}>http://{a}:{status.port}</li>)}</ul>
                <p className="text-muted text-[12px]">Enable only on a private office network. Configure HTTPS and a Windows Firewall rule limited to the <b>Private</b> profile (see LAN-DEPLOYMENT.md). Takes effect after the server restarts.</p>
                <Checkbox label="I confirm this server is on a private office network and not exposed to the internet." checked={lanConfirm} onChange={setLanConfirm} />
              </div>
            )}
          </div>
        )}

        {step === 6 && (
          <div className="space-y-4 text-[13px]">
            {result ? (
              <>
                <p className="font-semibold">Setup complete.</p>
                {result.demo && <p>Demo accounts were created with random passwords. A Super Administrator can view them in Settings → Demo data.</p>}
                {result.restart_required && <p className="text-warn">Restart the server to activate office-network access: {result.lan_urls.join(", ")}</p>}
                <div><div className="t-section mb-1">Recommended next steps</div>
                  <ol className="list-decimal pl-5 space-y-0.5">
                    <li>Create employee accounts (Employees → New).</li>
                    <li>Review detected project folders (Storage Management).</li>
                    <li>Set working hours, weekly holidays and leave policies (Settings).</li>
                    <li>Create and verify the first backup (Backup and Restore).</li>
                  </ol></div>
                <Button variant="primary" onClick={() => refresh()}>Open the dashboard</Button>
              </>
            ) : (
              <>
                <KV items={[["Mode", mode === "demo" ? "Local demonstration" : "Main office server"], ["Administrator", `${admin.full_name} (${admin.username})`],
                  ["Backup folder", backupDir || "default"], ["Project folders", folders.filter(Boolean).join(", ") || "none (skip)"],
                  ["Network", lan ? "Office network (after restart)" : "This computer only"]]} />
                {err && <div className="text-danger border border-danger px-2 py-1.5 text-[12px]" role="alert">{err}</div>}
                <Button variant="primary" onClick={finish} disabled={busy}>{busy ? "Setting up…" : "Complete setup"}</Button>
              </>
            )}
          </div>
        )}

        {step < 6 && (
          <div className="flex gap-2 mt-8">
            {step > 0 && <Button onClick={() => setStep(step - 1)}>Back</Button>}
            {step < 5 && <Button variant="primary" disabled={!canNext} onClick={() => setStep(step + 1)}>Continue</Button>}
            {step === 5 && <Button variant="primary" disabled={!canNext} onClick={() => setStep(6)}>Review</Button>}
          </div>
        )}
      </main>
    </div>
  );
}
