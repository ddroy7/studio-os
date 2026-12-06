/** Shared helpers for the file explorer, transfers and storage pages. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { File, FileImage, FileText, Folder, Box, Archive, PenTool, Trash2 } from "lucide-react";
import { del, errMsg, get, post, qs } from "../../services/api";
import { Badge, Button, Checkbox, Empty, ErrorBox, Field, Input, Select, Spinner, Textarea, fmtDateTime, toast, titleCase } from "../../components/ui";
import { ProjectSelect, UserSelect } from "../../components/pickers";

export const FILE_ACTIONS = ["view", "preview", "download", "upload", "revise", "share", "approve", "manage"] as const;
export const PRINCIPAL_TYPES = [
  { value: "user", label: "User" },
  { value: "project_team", label: "Project team" },
  { value: "project_role", label: "Project role" },
  { value: "department", label: "Department" },
  { value: "role", label: "System role" },
];
export const PROJECT_ROLES = ["manager", "architect", "designer", "member", "site", "viewer"];

export const useDepartments = () =>
  useQuery({ queryKey: ["departments"], queryFn: () => get<any[]>("/departments"), staleTime: 300_000 });
export const useRoles = () => useQuery({ queryKey: ["roles"], queryFn: () => get<any[]>("/roles"), staleTime: 300_000 });

export function FileIcon({ f, size = 14 }: { f: any; size?: number }) {
  const cls = "text-muted shrink-0";
  if (f.is_dir) return <Folder size={size} className={cls} />;
  switch (f.category) {
    case "image": return <FileImage size={size} className={cls} />;
    case "document": return <FileText size={size} className={cls} />;
    case "cad": case "graphics": return <PenTool size={size} className={cls} />;
    case "bim": case "model3d": return <Box size={size} className={cls} />;
    case "archive": return <Archive size={size} className={cls} />;
    default: return <File size={size} className={cls} />;
  }
}

/** Read-only in-browser preview. Never executes files: PDFs in a sandboxed iframe, images, plain text. */
export function FilePreview({ file }: { file: any }) {
  const ext = (file.extension ?? "").toLowerCase();
  const url = `/api/files/${file.id}/preview`;
  const isText = ["txt", "csv", "md"].includes(ext);
  const text = useQuery({ queryKey: ["file-preview-text", file.id], queryFn: () => get<string>(`/files/${file.id}/preview`), enabled: isText });
  if (!file.previewable) return <Empty>No in-browser preview for .{ext || "?"} files. Download it and open it in its native application.</Empty>;
  if (!file.actions?.includes("preview")) return <Empty>You do not have preview permission for this file.</Empty>;
  if (ext === "pdf") return <iframe title={`Preview of ${file.name}`} src={url} className="w-full h-[420px] border border-line bg-surface" />;
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext))
    return <img src={url} alt={file.name} className="max-w-full max-h-[420px] border border-line bg-surface mx-auto" />;
  if (isText) {
    if (text.isLoading) return <Spinner />;
    if (text.error) return <ErrorBox error={text.error} />;
    const body = typeof text.data === "string" ? text.data : JSON.stringify(text.data, null, 2);
    if (ext === "csv") {
      const rows = body.split(/\r?\n/).filter(Boolean).slice(0, 200).map((l) => l.split(","));
      return (
        <div className="overflow-auto max-h-[420px] border border-line">
          <table className="ds"><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => i === 0 ? <th key={j}>{c}</th> : <td key={j}>{c}</td>)}</tr>)}</tbody></table>
        </div>
      );
    }
    return <pre className="text-[12px] font-mono whitespace-pre-wrap break-words border border-line bg-surface p-2 max-h-[420px] overflow-auto">{body}</pre>;
  }
  return <Empty>No preview available.</Empty>;
}

/** Request access to a file the user can reference but not (fully) open. */
export function RequestAccessForm({ fileId, defaultActions = ["view", "preview", "download"], onDone }: {
  fileId: number; defaultActions?: string[]; onDone?: () => void;
}) {
  const [actions, setActions] = useState<string[]>(defaultActions);
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: () => post(`/files/${fileId}/request-access`, { actions, reason }),
    onSuccess: () => { toast.ok("Access request sent to the project manager / file administrators"); setReason(""); onDone?.(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className="space-y-2">
      <div>
        <span className="label-caps block mb-1">Requested permissions</span>
        <div className="flex flex-wrap gap-3">
          {["view", "preview", "download", "revise"].map((a) => (
            <Checkbox key={a} label={titleCase(a)} checked={actions.includes(a)}
              onChange={(v) => setActions(v ? [...actions, a] : actions.filter((x) => x !== a))} />
          ))}
        </div>
      </div>
      <Field label="Reason"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why do you need this file?" /></Field>
      <Button variant="primary" size="sm" disabled={!actions.length || m.isPending} onClick={() => m.mutate()}>Request access</Button>
    </div>
  );
}

/** List / grant / revoke permissions on one path (file or folder). Inherited grants come from parent folders. */
export function PermissionsPanel({ rootId, relPath, isFolder }: { rootId: number; relPath: string; isFolder: boolean }) {
  const qc = useQueryClient();
  const key = ["file-perms", rootId, relPath];
  const list = useQuery({ queryKey: key, queryFn: () => get<any[]>(`/files/permissions/list${qs({ root_id: rootId, rel_path: relPath })}`) });
  const deps = useDepartments();
  const roles = useRoles();
  const [ptype, setPtype] = useState("user");
  const [pid, setPid] = useState<number | null>(null);
  const [pval, setPval] = useState("");
  const [effect, setEffect] = useState("allow");
  const [acts, setActs] = useState<string[]>(["view", "preview", "download"]);
  const [note, setNote] = useState("");
  const needsId = ["user", "project_team", "project_role", "department"].includes(ptype);
  const needsVal = ["project_role", "role"].includes(ptype);
  const grant = useMutation({
    mutationFn: () => post("/files/permissions", {
      root_id: rootId, rel_path: relPath, is_folder: isFolder, principal_type: ptype,
      principal_id: needsId ? pid : null, principal_value: needsVal ? pval : "", actions: acts, effect, note,
    }),
    onSuccess: () => { toast.ok(effect === "deny" ? "Restriction added" : "Access granted"); setNote(""); qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ["file"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const revoke = useMutation({
    mutationFn: (id: number) => del(`/files/permissions/${id}`),
    onSuccess: () => { toast.ok("Permission revoked"); qc.invalidateQueries({ queryKey: key }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const ready = acts.length > 0 && (!needsId || pid) && (!needsVal || pval);
  return (
    <div className="space-y-3">
      {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={list.error} /> : (
        (list.data ?? []).length === 0 ? <Empty>No explicit grants. Access comes from project management and task assignments.</Empty> : (
          <div className="border border-line overflow-x-auto">
            <table className="ds">
              <thead><tr><th>Principal</th><th>Effect</th><th>Actions</th><th>Source</th><th /></tr></thead>
              <tbody>
                {list.data!.map((g) => (
                  <tr key={g.id}>
                    <td>{g.principal_label}<div className="text-[11px] text-muted">by {g.granted_by_name || "—"}{g.note ? ` · ${g.note}` : ""}</div></td>
                    <td><Badge tone={g.effect === "deny" ? "danger" : "ok"}>{g.effect}</Badge></td>
                    <td className="text-[11.5px]">{(g.actions ?? []).join(", ")}</td>
                    <td className="text-[11.5px]">{g.inherited ? <span title={g.rel_path || "/"}>Inherited from {g.rel_path || "storage root"}</span> : "This item"}</td>
                    <td>{!g.inherited && (
                      <button aria-label="Revoke permission" className="p-1 hover:bg-surface text-danger" onClick={() => revoke.mutate(g.id)}><Trash2 size={13} /></button>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      <div className="border border-line p-3 space-y-2">
        <div className="label-caps !text-ink">Add grant or restriction</div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Principal type">
            <Select value={ptype} onChange={(e) => { setPtype(e.target.value); setPid(null); setPval(""); }} options={PRINCIPAL_TYPES} />
          </Field>
          <Field label="Effect">
            <Select value={effect} onChange={(e) => setEffect(e.target.value)} options={[{ value: "allow", label: "Allow" }, { value: "deny", label: "Deny (restriction)" }]} />
          </Field>
          {ptype === "user" && <Field label="User" className="col-span-2"><UserSelect value={pid} onChange={setPid} /></Field>}
          {(ptype === "project_team" || ptype === "project_role") && <Field label="Project" className={ptype === "project_team" ? "col-span-2" : ""}><ProjectSelect value={pid} onChange={setPid} /></Field>}
          {ptype === "project_role" && <Field label="Project role"><Select value={pval} onChange={(e) => setPval(e.target.value)} options={PROJECT_ROLES} placeholder="Select role…" /></Field>}
          {ptype === "department" && (
            <Field label="Department" className="col-span-2">
              <Select value={pid ?? ""} onChange={(e) => setPid(e.target.value ? Number(e.target.value) : null)}
                options={(deps.data ?? []).map((d) => ({ value: d.id, label: d.name }))} placeholder="Select department…" />
            </Field>
          )}
          {ptype === "role" && (
            <Field label="System role" className="col-span-2">
              <Select value={pval} onChange={(e) => setPval(e.target.value)} options={(roles.data ?? []).map((r) => ({ value: r.key, label: r.name }))} placeholder="Select role…" />
            </Field>
          )}
        </div>
        <div>
          <span className="label-caps block mb-1">Actions</span>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {FILE_ACTIONS.map((a) => (
              <Checkbox key={a} label={titleCase(a)} checked={acts.includes(a)} onChange={(v) => setActs(v ? [...acts, a] : acts.filter((x) => x !== a))} />
            ))}
          </div>
          {acts.includes("manage") && <div className="text-[11px] text-warn mt-1">“Manage” implies every other action, including managing permissions.</div>}
        </div>
        <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {isFolder && <div className="text-[11px] text-muted">Folder grants apply to everything inside the folder. Deny restrictions override broader grants.</div>}
        <Button size="sm" variant="primary" disabled={!ready || grant.isPending} onClick={() => grant.mutate()}>
          {effect === "deny" ? "Add restriction" : "Grant access"}
        </Button>
      </div>
    </div>
  );
}

/** Pending access requests the current user may decide. */
export function AccessRequests({ onOpenFile }: { onOpenFile: (id: number) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["access-requests"], queryFn: () => get<any[]>("/files/access-requests/pending") });
  const decide = useMutation({
    mutationFn: (v: { id: number; approve: boolean }) => post(`/files/access-requests/${v.id}/decide`, { approve: v.approve, note: "" }),
    onSuccess: (_d, v) => { toast.ok(v.approve ? "Access granted" : "Request declined"); qc.invalidateQueries({ queryKey: ["access-requests"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data?.length) return <Empty>No pending access requests for files you manage.</Empty>;
  return (
    <div className="border border-line overflow-x-auto">
      <table className="ds">
        <thead><tr><th>Requested by</th><th>File</th><th>Actions</th><th>Reason</th><th>Requested</th><th /></tr></thead>
        <tbody>
          {q.data.map((r) => (
            <tr key={r.id}>
              <td>{r.user?.name}</td>
              <td><button className="hover:underline text-left" onClick={() => onOpenFile(r.file.id)} title={r.file.rel_path}>{r.file.name}</button></td>
              <td className="text-[11.5px]">{(r.actions ?? []).join(", ")}</td>
              <td className="text-[12px]">{r.reason || "—"}</td>
              <td className="num">{fmtDateTime(r.created_at)}</td>
              <td className="whitespace-nowrap space-x-1">
                <Button size="sm" variant="primary" onClick={() => decide.mutate({ id: r.id, approve: true })}>Approve</Button>
                <Button size="sm" onClick={() => decide.mutate({ id: r.id, approve: false })}>Decline</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
