import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download, Eye, Send, Star, X } from "lucide-react";
import { ApiError, download, errMsg, get, post, upload } from "../../services/api";
import { Avatar, Badge, Button, Empty, ErrorBox, Field, IconButton, Input, Spinner, Status, Tabs, Textarea, fmtDateTime,
  fmtSize, sentence, toast } from "../../components/ui";
import { FileIcon, FilePreview, PermissionsPanel, RequestAccessForm, SubHeading, copyText, fileKind } from "./common";

/** Key/value list sized for the narrow side panel (shorter label column than the shared KV). */
function PanelKV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(84px,auto)_1fr] gap-x-4 gap-y-2 text-[13.5px]">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted whitespace-nowrap">{k}</dt>
          <dd className="min-w-0 break-words">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export type FileTabKey = "details" | "preview" | "versions" | "comments" | "permissions" | "activity";
type TabKey = FileTabKey;

/**
 * Right-hand file panel. `tab`/`onTabChange` are optional: when given the active tab is controlled
 * (the explorer keeps it in the URL so "Show versions" from the context menu can open it directly).
 */
export function FileDetailPanel({ fileId, onClose, onSelect, tab: tabProp, onTabChange }: {
  fileId: number; onClose: () => void; onSelect: (id: number) => void; tab?: FileTabKey; onTabChange?: (t: FileTabKey) => void;
}) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [tabState, setTabState] = useState<TabKey>(tabProp ?? "details");
  const tab = tabProp ?? tabState;
  const setTab = (t: TabKey) => { setTabState(t); onTabChange?.(t); };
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
  const pending = (a: string) => act.isPending && act.variables === a;

  const header = (title: ReactNode, sub?: ReactNode) => (
    <div className="flex items-start gap-2 pl-4 pr-2 py-2 border-b border-line min-h-[56px]">
      <div className="flex-1 min-w-0 pt-1.5">
        <h2 className="t-section break-words">{title}</h2>
        {sub && <div className="text-[12.5px] text-muted mt-0.5">{sub}</div>}
      </div>
      <IconButton label="Close details" tipPos="left" onClick={onClose}><X size={17} /></IconButton>
    </div>
  );

  const shell = "border-l border-line flex flex-col min-h-0 min-w-0 bg-bg";
  if (q.isLoading) return <aside className={shell} aria-label="File details">{header("File")}<div className="p-4"><Spinner /></div></aside>;
  if (q.error) {
    const st = q.error instanceof ApiError ? q.error.status : 0;
    return (
      <aside className={shell} aria-label="File details">
        {header("File unavailable")}
        <div className="p-4 space-y-4 overflow-y-auto">
          <div className="text-[13px] text-muted">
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
  const kind = fileKind(f);
  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: "details", label: "Details" },
    { key: "preview", label: "Preview" },
    { key: "versions", label: "Versions", count: f.versions?.length },
    { key: "comments", label: "Comments", count: f.comments?.length },
    ...(can("manage") ? [{ key: "permissions" as TabKey, label: "Permissions" }, { key: "activity" as TabKey, label: "Access log" }] : []),
  ];
  return (
    <aside className={shell} aria-label="File details">
      {header(<span className="flex items-start gap-2"><span className="mt-0.5"><FileIcon f={f} size={18} /></span><span className="min-w-0">{f.name}</span></span>,
        <>{kind.label}{kind.ext && ` · ${kind.ext}`}{f.size ? ` · ${fmtSize(f.size)}` : ""}{f.revision ? ` · Rev ${f.revision}` : ""}</>)}
      <div className="px-4 py-3 border-b border-line flex flex-wrap gap-2">
        {can("download") && !f.is_dir && <Button icon={<Download size={15} />} onClick={() => download(`/files/${f.id}/download`)}>Download</Button>}
        {(can("share") || can("download")) && !f.is_dir && (
          <Button icon={<Send size={15} />} onClick={() => nav(`/transfers?compose=1&file=${f.id}`)}>Send</Button>
        )}
        <Button variant="ghost" icon={<Star size={15} className={f.favorite ? "fill-current" : ""} />} onClick={() => act.mutate("favorite")}
          loading={pending("favorite")} disabled={act.isPending} aria-pressed={f.favorite}>{f.favorite ? "Favorite" : "Add favorite"}</Button>
        {f.review_status !== "for_review" && <Button variant="ghost" icon={<Eye size={15} />} loading={pending("mark-review")} disabled={act.isPending}
          onClick={() => act.mutate("mark-review")}>Mark for review</Button>}
        {can("approve") && f.review_status !== "approved" && (
          <Button variant="ghost" icon={<Check size={15} />} loading={pending("approve")} disabled={act.isPending} onClick={() => act.mutate("approve")}>Approve</Button>
        )}
      </div>
      <div className="px-2"><Tabs tabs={tabs} value={tab} onChange={setTab} size="sm" /></div>
      <div className="p-4 overflow-y-auto flex-1 space-y-4">
        {tab === "details" && <Details f={f} onSelect={onSelect} />}
        {tab === "preview" && <FilePreview file={f} />}
        {tab === "versions" && <Versions f={f} onChanged={refresh} />}
        {tab === "comments" && <Comments f={f} onChanged={refresh} />}
        {tab === "permissions" && can("manage") && <PermissionsPanel rootId={f.root_id} relPath={f.rel_path} isFolder={!!f.is_dir} />}
        {tab === "activity" && (
          (f.access_history ?? []).length === 0 ? <Empty>No recorded previews or downloads.</Empty> : (
            <div className="border border-line rounded-sm overflow-x-auto">
              <table className="ds"><thead><tr><th>User</th><th>Action</th><th>When</th></tr></thead>
                <tbody>{f.access_history.map((a: any, i: number) => <tr key={i}><td>{a.user}</td><td>{sentence(a.action)}</td><td className="num whitespace-nowrap">{fmtDateTime(a.at)}</td></tr>)}</tbody>
              </table>
            </div>
          )
        )}
        {tab === "permissions" && !can("manage") && <Empty>You do not manage permissions for this file.</Empty>}
      </div>
    </aside>
  );
}

function Details({ f, onSelect }: { f: any; onSelect: (id: number) => void }) {
  const acts: string[] = f.actions ?? [];
  const missing = ["preview", "download"].filter((a) => !acts.includes(a));
  const kind = fileKind(f);
  return (
    <>
      <PanelKV items={[
        ["Type", <>{kind.label} {f.extension && <span className="text-muted">.{f.extension}</span>}</>],
        ["Size", <span className="num">{fmtSize(f.size)}</span>],
        ["Modified", <span className="num">{fmtDateTime(f.modified)}</span>],
        ["Revision", f.revision || "—"],
        ["Status", <span className="flex gap-1 flex-wrap"><Status value={f.status} />{f.review_status && <Status value={f.review_status === "for_review" ? "under_review" : f.review_status} />}</span>],
        ["Project", f.project ? <Link className="hover:underline" to={`/projects/${f.project.id}`}>{f.project.code} · {f.project.name}</Link> : "—"],
        ["Location", <span className="text-[12.5px] break-words">{f.root_name} / {f.rel_path}</span>],
        ...(f.previous_path ? [["Previous path", <span className="text-[12.5px] break-words">{f.previous_path}</span>] as [string, ReactNode]] : []),
        ...(f.native_path ? [["Native path", (
          <span className="flex items-start gap-1">
            <code className="text-[12px] font-mono break-all flex-1">{f.native_path}</code>
            <IconButton label="Copy native path" tipPos="left" className="h-7 w-7 -mt-1" onClick={() => copyText(f.native_path, "Path")}><Copy size={13} /></IconButton>
          </span>
        )] as [string, ReactNode]] : []),
        ["SHA-256", f.content_hash ? <code className="text-[12px] font-mono break-all">{f.content_hash}</code> : "Not hashed"],
        ["Your access", <span className="text-[12.5px]">{acts.map(sentence).join(", ") || "—"}</span>],
      ]} />
      {f.native_path && <p className="text-[12.5px] text-muted">Open the native path in Explorer/Finder on your workstation. Files are never executed from the browser.</p>}
      {(f.revisions ?? []).length > 1 && (
        <section>
          <SubHeading>Revisions in this folder</SubHeading>
          <ul className="border border-line rounded-sm divide-y divide-line">
            {f.revisions.map((r: any) => (
              <li key={r.id}>
                <button onClick={() => onSelect(r.id)} aria-current={r.id === f.id || undefined}
                  className={"w-full text-left px-3 py-2 text-[13px] hover:bg-surface flex gap-2 " + (r.id === f.id ? "font-semibold bg-surface" : "")}>
                  <span className="w-10 shrink-0">{r.revision || "—"}</span><span className="flex-1 truncate">{r.name}</span>
                  <span className="text-muted num text-[12.5px] whitespace-nowrap">{fmtDateTime(r.modified)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(f.tasks ?? []).length > 0 && (
        <section>
          <SubHeading>Linked tasks</SubHeading>
          <ul className="space-y-1.5">
            {f.tasks.map((t: any) => <li key={t.id} className="flex gap-2 items-center"><Link to={`/tasks/${t.id}`} className="hover:underline flex-1 min-w-0 truncate">{t.title}</Link><Status value={t.status} /></li>)}
          </ul>
        </section>
      )}
      {missing.length > 0 && (
        <section className="border border-line rounded-sm p-4">
          <SubHeading>Need more access?</SubHeading>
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
        <div className="border border-line rounded-sm overflow-x-auto">
          <table className="ds">
            <thead><tr><th>#</th><th>Kind</th><th>Label</th><th>By / when</th><th className="text-right">Size</th><th><span className="sr-only">Download</span></th></tr></thead>
            <tbody>
              {f.versions.map((v: any) => (
                <tr key={v.id}>
                  <td className="num">{v.version_no}</td>
                  <td><Badge tone={v.kind === "snapshot" ? "solid" : undefined}>{sentence(v.kind)}</Badge>{v.immutable && <span className="text-[12px] text-muted ml-1">Immutable</span>}</td>
                  <td>{v.label || "—"}{v.note && <div className="text-[12px] text-muted">{v.note}</div>}
                    {v.sha256 && <div className="text-[12px] text-muted font-mono" title={v.sha256}>sha256 {v.sha256.slice(0, 12)}…</div>}</td>
                  <td className="text-[12.5px]">{v.by || "—"}<div className="text-muted num whitespace-nowrap">{fmtDateTime(v.created_at)}</div></td>
                  <td className="num text-right whitespace-nowrap">{fmtSize(v.size)}</td>
                  <td>{acts.includes("download") && v.kind !== "source" && (
                    <IconButton label={`Download version ${v.version_no}`} tipPos="left" className="h-8 w-8" onClick={() => download(`/files/versions/${v.id}/download`)}><Download size={14} /></IconButton>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[12.5px] text-muted">“Source” versions record the state of the original file (checksum and date) and are downloaded from the file itself.</p>
      {canUpload && (
        <section className="border border-line rounded-sm p-4 space-y-3">
          <SubHeading className="!mb-0">Upload new version</SubHeading>
          <Field label="File" required><input ref={fileRef} type="file" className="text-[13px] block w-full file:mr-3 file:h-9 file:px-3 file:border file:border-solid file:border-line-strong file:rounded-sm file:bg-bg file:text-[14px] file:font-medium hover:file:bg-surface" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Label" optional hint="e.g. R03"><Input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} /></Field>
            <Field label="Note" optional><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
          <p className="text-[12.5px] text-muted">Stored in application storage. The original folder is not modified.</p>
          <Button variant="primary" loading={up.isPending} onClick={() => up.mutate()}>{up.isPending ? "Uploading…" : "Upload version"}</Button>
        </section>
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
        <ul className="space-y-3">
          {f.comments.map((c: any) => (
            <li key={c.id} className="flex gap-2.5">
              <Avatar name={c.user?.name} size={28} />
              <div className="min-w-0">
                <div className="text-[12.5px]"><span className="font-semibold text-ink">{c.user?.name ?? "—"}</span> <span className="text-muted num">{fmtDateTime(c.created_at)}</span></div>
                <div className="whitespace-pre-wrap break-words">{c.body}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Field label="Add comment"><Textarea value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <Button variant="primary" disabled={!body.trim()} loading={m.isPending} onClick={() => m.mutate()}>Post comment</Button>
    </>
  );
}
