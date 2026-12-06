import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download, Eye, Send, Star, X } from "lucide-react";
import { ApiError, download, errMsg, get, post, upload } from "../../services/api";
import { Avatar, Badge, Button, Empty, ErrorBox, Field, Input, KV, Spinner, Status, Tabs, Textarea, fmtDateTime,
  fmtSize, titleCase, toast } from "../../components/ui";
import { FileIcon, FilePreview, PermissionsPanel, RequestAccessForm } from "./common";

type TabKey = "details" | "preview" | "versions" | "comments" | "permissions" | "activity";

export function FileDetailPanel({ fileId, onClose, onSelect }: { fileId: number; onClose: () => void; onSelect: (id: number) => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [tab, setTab] = useState<TabKey>("details");
  const q = useQuery({ queryKey: ["file", fileId], queryFn: () => get<any>(`/files/${fileId}`), retry: false });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["file", fileId] }); qc.invalidateQueries({ queryKey: ["files"] }); };
  const act = useMutation({
    mutationFn: (a: "favorite" | "mark-review" | "approve") => post(`/files/${fileId}/${a}`),
    onSuccess: (d: any, a) => {
      toast.ok(a === "favorite" ? (d.favorite ? "Added to favorites" : "Removed from favorites")
        : a === "approve" ? "File approved — a checksum record was stored" : "Marked for review; the project manager was notified");
      refresh();
      qc.invalidateQueries({ queryKey: ["file-favorites"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const header = (title: ReactNode) => (
    <div className="flex items-start gap-2 px-3 py-2 border-b border-line">
      <div className="flex-1 min-w-0 font-semibold break-words">{title}</div>
      <button onClick={onClose} aria-label="Close details" className="p-1 hover:bg-surface"><X size={14} /></button>
    </div>
  );

  if (q.isLoading) return <aside className="border-l border-line">{header("File")}<div className="p-3"><Spinner /></div></aside>;
  if (q.error) {
    const st = q.error instanceof ApiError ? q.error.status : 0;
    return (
      <aside className="border-l border-line">
        {header("File unavailable")}
        <div className="p-3 space-y-3">
          <div className="text-[12.5px] text-muted">
            {st === 404 || st === 403 ? "This file does not exist or you do not have permission to open it. If it was sent to you, you can request access." : errMsg(q.error)}
          </div>
          {(st === 404 || st === 403) && <RequestAccessForm fileId={fileId} />}
        </div>
      </aside>
    );
  }
  const f = q.data;
  const acts: string[] = f.actions ?? [];
  const can = (a: string) => acts.includes(a);
  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: "details", label: "Details" },
    { key: "preview", label: "Preview" },
    { key: "versions", label: "Versions", count: f.versions?.length },
    { key: "comments", label: "Comments", count: f.comments?.length },
    ...(can("manage") ? [{ key: "permissions" as TabKey, label: "Permissions" }, { key: "activity" as TabKey, label: "Access log" }] : []),
  ];
  return (
    <aside className="border-l border-line flex flex-col min-h-0">
      {header(<span className="flex items-center gap-1.5"><FileIcon f={f} /> {f.name}</span>)}
      <div className="px-3 py-2 border-b border-line flex flex-wrap gap-1.5">
        {can("download") && <Button size="sm" icon={<Download size={13} />} onClick={() => download(`/files/${f.id}/download`)}>Download</Button>}
        {(can("share") || can("download")) && (
          <Button size="sm" icon={<Send size={13} />} onClick={() => nav(`/transfers?compose=1&file=${f.id}`)}>Send</Button>
        )}
        <Button size="sm" variant="ghost" icon={<Star size={13} className={f.favorite ? "fill-current" : ""} />} onClick={() => act.mutate("favorite")}
          aria-pressed={f.favorite}>{f.favorite ? "Favorite" : "Add favorite"}</Button>
        {f.review_status !== "for_review" && <Button size="sm" variant="ghost" icon={<Eye size={13} />} onClick={() => act.mutate("mark-review")}>Mark for review</Button>}
        {can("approve") && f.review_status !== "approved" && (
          <Button size="sm" variant="ghost" icon={<Check size={13} />} onClick={() => act.mutate("approve")}>Approve</Button>
        )}
      </div>
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      <div className="p-3 overflow-y-auto flex-1 space-y-3">
        {tab === "details" && <Details f={f} onSelect={onSelect} />}
        {tab === "preview" && <FilePreview file={f} />}
        {tab === "versions" && <Versions f={f} onChanged={refresh} />}
        {tab === "comments" && <Comments f={f} onChanged={refresh} />}
        {tab === "permissions" && can("manage") && <PermissionsPanel rootId={f.root_id} relPath={f.rel_path} isFolder={!!f.is_dir} />}
        {tab === "activity" && (
          (f.access_history ?? []).length === 0 ? <Empty>No recorded previews or downloads.</Empty> : (
            <table className="ds"><thead><tr><th>User</th><th>Action</th><th>When</th></tr></thead>
              <tbody>{f.access_history.map((a: any, i: number) => <tr key={i}><td>{a.user}</td><td>{titleCase(a.action)}</td><td className="num">{fmtDateTime(a.at)}</td></tr>)}</tbody>
            </table>
          )
        )}
      </div>
    </aside>
  );
}

function Details({ f, onSelect }: { f: any; onSelect: (id: number) => void }) {
  const acts: string[] = f.actions ?? [];
  const missing = ["preview", "download"].filter((a) => !acts.includes(a));
  const copy = () => navigator.clipboard?.writeText(f.native_path).then(() => toast.ok("Path copied"), () => toast.error("Copy failed"));
  return (
    <>
      <KV items={[
        ["Type", <>{titleCase(f.category)} {f.extension && <span className="text-muted">.{f.extension}</span>}</>],
        ["Size", fmtSize(f.size)],
        ["Modified", fmtDateTime(f.modified)],
        ["Revision", f.revision || "—"],
        ["Status", <span className="flex gap-1 flex-wrap"><Status value={f.status} />{f.review_status && <Status value={f.review_status === "for_review" ? "under_review" : f.review_status} />}</span>],
        ["Project", f.project ? <Link className="hover:underline" to={`/projects/${f.project.id}`}>{f.project.code} · {f.project.name}</Link> : "—"],
        ["Location", <span className="text-[12px]">{f.root_name} / {f.rel_path}</span>],
        ...(f.previous_path ? [["Previous path", <span className="text-[12px]">{f.previous_path}</span>] as [string, ReactNode]] : []),
        ...(f.native_path ? [["Native path", (
          <span className="flex items-start gap-1">
            <code className="text-[11px] font-mono break-all">{f.native_path}</code>
            <button aria-label="Copy native path" className="p-0.5 hover:bg-surface" onClick={copy}><Copy size={12} /></button>
          </span>
        )] as [string, ReactNode]] : []),
        ["SHA-256", f.content_hash ? <code className="text-[11px] font-mono break-all">{f.content_hash}</code> : "Not hashed"],
        ["Your access", <span className="text-[12px]">{acts.join(", ") || "—"}</span>],
      ]} />
      {f.native_path && <div className="text-[11px] text-muted">Open the native path in Explorer/Finder on your workstation. Files are never executed from the browser.</div>}
      {(f.revisions ?? []).length > 1 && (
        <section>
          <div className="label-caps mb-1">Revisions in this folder</div>
          <ul className="border border-line divide-y divide-line">
            {f.revisions.map((r: any) => (
              <li key={r.id}>
                <button onClick={() => onSelect(r.id)} className={"w-full text-left px-2 py-1 text-[12px] hover:bg-surface flex gap-2 " + (r.id === f.id ? "font-semibold" : "")}>
                  <span className="w-10">{r.revision || "—"}</span><span className="flex-1 truncate">{r.name}</span>
                  <span className="text-muted num">{fmtDateTime(r.modified)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(f.tasks ?? []).length > 0 && (
        <section>
          <div className="label-caps mb-1">Linked tasks</div>
          <ul className="space-y-1">
            {f.tasks.map((t: any) => <li key={t.id} className="flex gap-2 items-center"><Link to={`/tasks/${t.id}`} className="hover:underline flex-1">{t.title}</Link><Status value={t.status} /></li>)}
          </ul>
        </section>
      )}
      {missing.length > 0 && (
        <section className="border border-line p-2">
          <div className="label-caps mb-1">Need more access?</div>
          <RequestAccessForm fileId={f.id} defaultActions={missing} />
        </section>
      )}
    </>
  );
}

function Versions({ f, onChanged }: { f: any; onChanged: () => void }) {
  const acts: string[] = f.actions ?? [];
  const canUpload = acts.includes("upload") || acts.includes("revise");
  const fileRef = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const up = useMutation({
    mutationFn: () => {
      const file = fileRef.current?.files?.[0];
      if (!file) throw new Error("Choose a file to upload");
      const fd = new FormData();
      fd.append("file", file);
      fd.append("label", label);
      fd.append("note", note);
      return upload(`/files/${f.id}/versions`, fd);
    },
    onSuccess: (d: any) => {
      toast.ok(`Version ${d.version_no} stored`);
      setLabel(""); setNote("");
      if (fileRef.current) fileRef.current.value = "";
      onChanged();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <>
      {(f.versions ?? []).length === 0 ? <Empty>No recorded versions yet. Versions are created by uploads, approvals and formal issues.</Empty> : (
        <div className="border border-line overflow-x-auto">
          <table className="ds">
            <thead><tr><th>#</th><th>Kind</th><th>Label</th><th>By / when</th><th>Size</th><th /></tr></thead>
            <tbody>
              {f.versions.map((v: any) => (
                <tr key={v.id}>
                  <td className="num">{v.version_no}</td>
                  <td><Badge tone={v.kind === "snapshot" ? "solid" : undefined}>{v.kind}</Badge>{v.immutable && <span className="text-[10.5px] text-muted ml-1">immutable</span>}</td>
                  <td>{v.label || "—"}{v.note && <div className="text-[11px] text-muted">{v.note}</div>}
                    {v.sha256 && <div className="text-[10.5px] text-muted font-mono" title={v.sha256}>sha256 {v.sha256.slice(0, 12)}…</div>}</td>
                  <td className="text-[12px]">{v.by || "—"}<div className="text-muted num">{fmtDateTime(v.created_at)}</div></td>
                  <td className="num">{fmtSize(v.size)}</td>
                  <td>{acts.includes("download") && v.kind !== "source" && (
                    <button aria-label={`Download version ${v.version_no}`} className="p-1 hover:bg-surface" onClick={() => download(`/files/versions/${v.id}/download`)}><Download size={13} /></button>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="text-[11px] text-muted">“Source” versions record the state of the original file (checksum and date) and are downloaded from the file itself.</div>
      {canUpload && (
        <div className="border border-line p-3 space-y-2">
          <div className="label-caps !text-ink">Upload new version</div>
          <Field label="File"><input ref={fileRef} type="file" className="text-[12px]" aria-label="Version file" /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Label (e.g. R03)"><Input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} /></Field>
            <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
          <div className="text-[11px] text-muted">Stored in application storage. The original folder is not modified.</div>
          <Button size="sm" variant="primary" disabled={up.isPending} onClick={() => up.mutate()}>{up.isPending ? "Uploading…" : "Upload version"}</Button>
        </div>
      )}
    </>
  );
}

function Comments({ f, onChanged }: { f: any; onChanged: () => void }) {
  const [body, setBody] = useState("");
  const m = useMutation({
    mutationFn: () => post(`/files/${f.id}/comments`, { body }),
    onSuccess: () => { setBody(""); onChanged(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <>
      {(f.comments ?? []).length === 0 ? <Empty>No comments.</Empty> : (
        <ul className="space-y-2">
          {f.comments.map((c: any) => (
            <li key={c.id} className="flex gap-2">
              <Avatar name={c.user?.name} />
              <div className="min-w-0">
                <div className="text-[12px]"><span className="font-semibold">{c.user?.name ?? "—"}</span> <span className="text-muted num">{fmtDateTime(c.created_at)}</span></div>
                <div className="whitespace-pre-wrap break-words">{c.body}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Field label="Add comment"><Textarea value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <Button size="sm" variant="primary" disabled={!body.trim() || m.isPending} onClick={() => m.mutate()}>Post comment</Button>
    </>
  );
}
