import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Archive, Eye, FlaskConical, RotateCcw, ShieldCheck } from "lucide-react";
import { get, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Badge, Button, DataTable, Empty, ErrorBox, KV, Modal, Page, PageHeader, Panel, Spinner, Status, fmtDateTime, fmtSize, titleCase } from "../components/ui";
import { ConfirmTextModal, useAct } from "./admin/shared";

export default function Backup() {
  const { me } = useAuth();
  const isSuper = me?.user.role === "super_admin";
  const q = useQuery({ queryKey: ["backups"], queryFn: () => get<any[]>("/backups") });
  const [result, setResult] = useState<{ title: string; data: any } | null>(null);
  const [restore, setRestore] = useState<any>(null);
  const create = useAct(() => post<any>("/backups"), { ok: (r: any) => `Backup ${r.status === "failed" ? "FAILED" : "created"}`, invalidate: ["backups"] });
  const verify = useAct((id: number) => post<any>(`/backups/${id}/verify`), {
    invalidate: ["backups"], onDone: (r: any, id) => setResult({ title: `Verify backup #${id}`, data: r }),
  });
  const preview = useAct((id: number) => get<any>(`/backups/${id}/preview`), { onDone: (r: any, id) => setResult({ title: `Contents of backup #${id}`, data: r }) });
  const test = useAct((id: number) => post<any>(`/backups/${id}/test-restore`), {
    onDone: (r: any, id) => setResult({ title: `Isolated test restore of backup #${id}`, data: r }),
  });
  const live = useAct((id: number) => post<any>(`/backups/${id}/restore`, { confirm_text: "RESTORE" }), {
    invalidate: ["backups"], onDone: (r: any, id) => { setRestore(null); setResult({ title: `Live restore from backup #${id}`, data: r }); },
  });
  const busy = verify.isPending || preview.isPending || test.isPending;
  const rows = q.data ?? [];
  return (
    <>
      <PageHeader title="Backup and restore" subtitle="SQLite database snapshots with SHA-256 checksums. Project files on storage roots are not included — back those up separately."
        actions={<Button variant="primary" icon={<Archive size={14} />} disabled={create.isPending} onClick={() => create.mutate()}>{create.isPending ? "Creating…" : "Back up now"}</Button>} />
      <Page>
        <p className="text-[12px] text-muted">Automatic daily backup schedule and retention are configured in <Link className="underline" to="/settings?tab=backup">Settings → Backup</Link>.</p>
        <ErrorBox error={q.error} />
        {q.isLoading ? <Spinner /> : rows.length === 0 ? <Empty>No backups yet.</Empty> : (
          <DataTable rows={rows} initialSort={{ key: "created_at", dir: -1 }} columns={[
            { key: "id", label: "#", className: "num" },
            { key: "created_at", label: "Created", render: (b: any) => fmtDateTime(b.created_at) },
            { key: "kind", label: "Kind", render: (b: any) => titleCase(b.kind) },
            { key: "size", label: "Size", className: "num", render: (b: any) => fmtSize(b.size) },
            { key: "status", label: "Status", render: (b: any) => <Status value={b.status} /> },
            { key: "verified_at", label: "Verified", render: (b: any) => b.verified_at ? <span className="text-ok">{fmtDateTime(b.verified_at)}</span> : <span className="text-muted">not verified</span> },
            { key: "sha256", label: "SHA-256", render: (b: any) => b.sha256 ? <code className="text-[12px]" title={b.sha256}>{b.sha256.slice(0, 16)}…</code> : "—" },
            { key: "path", label: "File", render: (b: any) => <span className="text-[12.5px] break-all" title={b.path}>{b.path.split(/[\\/]/).pop()}</span> },
            { key: "act", label: "", render: (b: any) => b.kind !== "restore_log" && b.status !== "failed" && b.status !== "deleted" && (
              <span className="flex gap-1">
                <Button size="sm" variant="ghost" icon={<ShieldCheck size={13} />} disabled={busy} onClick={() => verify.mutate(b.id)}>Verify</Button>
                <Button size="sm" variant="ghost" icon={<Eye size={13} />} disabled={busy} onClick={() => preview.mutate(b.id)}>Preview</Button>
                <Button size="sm" variant="ghost" icon={<FlaskConical size={13} />} disabled={busy} onClick={() => test.mutate(b.id)}>Test restore</Button>
                {isSuper && <Button size="sm" variant="danger" icon={<RotateCcw size={13} />} onClick={() => setRestore(b)}>Restore…</Button>}
              </span>) },
          ]} />
        )}
        {busy && <div className="text-muted text-[12px]">Working…</div>}
        {!isSuper && <p className="text-[12.5px] text-muted">Restoring over the live database is limited to Super Administrators.</p>}
      </Page>

      <Modal open={!!result} onClose={() => setResult(null)} title={result?.title ?? ""} wide footer={<Button onClick={() => setResult(null)}>Close</Button>}>
        {result && <ResultView data={result.data} />}
      </Modal>

      <ConfirmTextModal open={!!restore} onClose={() => setRestore(null)} phrase="RESTORE" title={`Restore live database from backup #${restore?.id}`}
        confirmLabel="Restore live database" busy={live.isPending} onConfirm={() => live.mutate(restore.id)} warning={<>
          <p className="font-semibold text-danger">This replaces ALL current data with the contents of this backup.</p>
          <p>Backup taken {fmtDateTime(restore?.created_at)}. Everything recorded after that moment — tasks, messages, timesheets, approvals — will be lost.</p>
          <p>The backup is verified and test-restored first, and a pre-restore backup of the current database is created automatically.
            Other users should be signed out; restart the server afterwards.</p>
        </>} />
    </>
  );
}

function ResultView({ data }: { data: any }) {
  if (!data) return null;
  const counts = data.counts as Record<string, any> | undefined;
  const current = data.current as Record<string, any> | undefined;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        {data.ok ? <Badge tone="ok">OK</Badge> : <Badge tone="danger">Failed</Badge>}
        <span className="text-[13px]">{data.message}</span>
      </div>
      {data.pre_restore_backup && <KV items={[["Pre-restore backup", <code className="text-[12.5px] break-all">{data.pre_restore_backup}</code>]]} />}
      {counts && (
        <table className="ds">
          <thead><tr><th>Table</th><th className="text-right">In backup</th>{current && <th className="text-right">Current</th>}</tr></thead>
          <tbody>{Object.keys(counts).map((k) => (
            <tr key={k}><td>{titleCase(k)}</td><td className="num text-right">{String(counts[k])}</td>
              {current && <td className={"num text-right" + (current[k] !== counts[k] ? " text-warn" : "")}>{String(current[k] ?? "—")}</td>}</tr>
          ))}</tbody>
        </table>
      )}
      {data.ok && data.pre_restore_backup && <p className="text-[12px] text-warn">Restart the server and ask all users to sign in again.</p>}
    </div>
  );
}
