/** Shared helpers for the file explorer, transfers, messenger and storage pages. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type KeyboardEvent as RKeyboardEvent,
  type PointerEvent as RPointerEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Box, DraftingCompass, File, FileArchive, FileImage, FileSpreadsheet, FileText, FileType2, FileVideo, Folder,
  PenTool, Presentation, Trash2 } from "lucide-react";
import { del, errMsg, get, post, qs } from "../../services/api";
import { Badge, Button, Checkbox, Empty, ErrorBox, Field, IconButton, Input, Select, Spinner, Textarea, cx, fmtDateTime, sentence, toast } from "../../components/ui";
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

// ---------------------------------------------------------------- file types
type Kind = { group: string; label: string; Icon: any };
const K = (group: string, label: string, Icon: any): Kind => ({ group, label, Icon });
/** Monochrome type mapping by extension (falls back to the indexer's category). */
const EXT_KIND: Record<string, Kind> = {
  dwg: K("cad", "AutoCAD drawing", DraftingCompass), dxf: K("cad", "DXF drawing", DraftingCompass),
  rvt: K("cad", "Revit model", DraftingCompass), rfa: K("cad", "Revit family", DraftingCompass),
  ifc: K("cad", "IFC model", DraftingCompass), skp: K("cad", "SketchUp model", DraftingCompass),
  "3dm": K("cad", "Rhino model", DraftingCompass), pln: K("cad", "Archicad project", DraftingCompass),
  obj: K("3d", "3D model", Box), fbx: K("3d", "3D model", Box), max: K("3d", "3ds Max scene", Box), blend: K("3d", "Blender scene", Box),
  "3ds": K("3d", "3D model", Box), stl: K("3d", "3D model", Box),
  pdf: K("pdf", "PDF document", FileText),
  xlsx: K("sheet", "Spreadsheet", FileSpreadsheet), xls: K("sheet", "Spreadsheet", FileSpreadsheet), csv: K("sheet", "CSV table", FileSpreadsheet),
  docx: K("doc", "Word document", FileType2), doc: K("doc", "Word document", FileType2), rtf: K("doc", "Document", FileType2),
  txt: K("doc", "Text file", FileType2), md: K("doc", "Text file", FileType2),
  pptx: K("slides", "Presentation", Presentation), ppt: K("slides", "Presentation", Presentation),
  jpg: K("image", "Image", FileImage), jpeg: K("image", "Image", FileImage), png: K("image", "Image", FileImage),
  tif: K("image", "Image", FileImage), tiff: K("image", "Image", FileImage), gif: K("image", "Image", FileImage),
  webp: K("image", "Image", FileImage), bmp: K("image", "Image", FileImage), psd: K("image", "Photoshop image", FileImage),
  zip: K("archive", "Archive", FileArchive), rar: K("archive", "Archive", FileArchive), "7z": K("archive", "Archive", FileArchive),
  mp4: K("video", "Video", FileVideo), mov: K("video", "Video", FileVideo),
};
const CATEGORY_KIND: Record<string, Kind> = {
  image: K("image", "Image", FileImage), document: K("doc", "Document", FileText), cad: K("cad", "CAD drawing", DraftingCompass),
  graphics: K("image", "Graphics", PenTool), bim: K("cad", "BIM model", DraftingCompass), model3d: K("3d", "3D model", Box),
  archive: K("archive", "Archive", Archive),
};
/** Human type description for a file row: { label: "AutoCAD drawing", ext: "DWG", Icon }. */
export function fileKind(f: any): Kind & { ext: string } {
  if (f?.is_dir) return { group: "folder", label: "Folder", Icon: Folder, ext: "" };
  const ext = String(f?.extension ?? "").toLowerCase().replace(/^\./, "");
  const k = EXT_KIND[ext] ?? CATEGORY_KIND[f?.category] ?? K("other", f?.category ? sentence(f.category) : "File", File);
  return { ...k, ext: ext.toUpperCase() };
}
/** Extensions the backend serves inline as images (GET /files/{id}/preview, requires the "preview" permission). */
export const IMAGE_PREVIEW_EXT = ["png", "jpg", "jpeg", "webp", "gif"];

/** Small monochrome type icon (list rows, pickers). Signature kept for existing callers. */
export function FileIcon({ f, size = 14 }: { f: any; size?: number }) {
  const { Icon } = fileKind(f);
  return <Icon size={size} className="text-muted shrink-0" aria-hidden />;
}

/** Large type tile used in grid view: icon plus a small extension label. */
export function FileTypeTile({ f, size = 40 }: { f: any; size?: number }) {
  const k = fileKind(f);
  return (
    <span className="relative inline-flex flex-col items-center justify-center text-muted" aria-hidden>
      <k.Icon size={size} strokeWidth={1.25} />
      {k.ext && (
        <span className="mt-1 px-1 h-[16px] leading-[16px] text-[10.5px] font-semibold tracking-wide border border-line-strong rounded-sm bg-bg text-ink">
          {k.ext.slice(0, 5)}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------- persisted UI state
/** useState persisted in localStorage (per-device UI preference only — never data). */
export function useStoredState<T>(key: string, initial: T, validate?: (v: any) => boolean) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return initial;
      const parsed = JSON.parse(raw);
      return validate && !validate(parsed) ? initial : parsed;
    } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } }, [key, v]);
  return [v, setV] as const;
}

/** Width of a resizable side pane, remembered per device. */
export function useStoredWidth(key: string, initial: number, min: number, max: number) {
  const [w, setW] = useStoredState<number>(key, initial, (x) => typeof x === "number" && isFinite(x));
  const clamp = useCallback((x: number) => Math.round(Math.max(min, Math.min(max, x))), [min, max]);
  return [clamp(w), (x: number) => setW(clamp(x)), { min, max }] as const;
}

/**
 * Vertical split handle (`.ds-resizer`). Drag with the pointer, or focus it and use ←/→ (Shift = larger steps),
 * Home/End for min/max. `side="left"` means the pane being resized is to the left of the handle.
 */
export function Resizer({ width, onChange, min, max, label, side = "left" }: {
  width: number; onChange: (w: number) => void; min: number; max: number; label: string; side?: "left" | "right";
}) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const dir = side === "left" ? 1 : -1;
  const onPointerDown = (e: RPointerEvent) => {
    e.preventDefault();
    start.current = { x: e.clientX, w: width };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: RPointerEvent) => {
    if (!start.current) return;
    onChange(start.current.w + (e.clientX - start.current.x) * dir);
  };
  const end = () => { start.current = null; };
  const onKey = (e: RKeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === "ArrowLeft") { e.preventDefault(); onChange(width - step * dir); }
    else if (e.key === "ArrowRight") { e.preventDefault(); onChange(width + step * dir); }
    else if (e.key === "Home") { e.preventDefault(); onChange(min); }
    else if (e.key === "End") { e.preventDefault(); onChange(max); }
  };
  return (
    <div role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={width} aria-valuemin={min} aria-valuemax={max}
      tabIndex={0} className="ds-resizer touch-none" title={`${label} — drag, or use the arrow keys`}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={end} onPointerCancel={end}
      onDoubleClick={() => onChange(Math.round((min + max) / 2))} onKeyDown={onKey} />
  );
}

// ---------------------------------------------------------------- context menu
export type MenuItem = { key: string; label: string; icon?: ReactNode; onSelect: () => void; disabled?: boolean; hint?: string } | "separator";

/**
 * Accessible context menu (role="menu"). Opened at a point (right-click) or under a trigger element.
 * Keyboard: ↑/↓/Home/End to move, Enter/Space to choose, Esc or Tab to close; focus returns to the opener.
 */
export function ContextMenu({ items, at, onClose, label }: {
  items: MenuItem[]; at: { x: number; y: number; returnFocus?: HTMLElement | null }; onClose: () => void; label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  const btns = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not([disabled])") ?? []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(4, Math.min(at.x, window.innerWidth - r.width - 8)), top: Math.max(4, Math.min(at.y, window.innerHeight - r.height - 8)) });
    btns()[0]?.focus();
  }, [at.x, at.y]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const onScroll = () => onClose();
    document.addEventListener("mousedown", close);
    window.addEventListener("resize", onScroll);
    window.addEventListener("blur", onScroll);
    return () => { document.removeEventListener("mousedown", close); window.removeEventListener("resize", onScroll); window.removeEventListener("blur", onScroll); };
  }, [onClose]);
  const finish = (fn?: () => void) => { onClose(); at.returnFocus?.focus?.(); fn?.(); };
  const onKey = (e: RKeyboardEvent) => {
    const list = btns();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); list[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); list[list.length - 1]?.focus(); }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); finish(); }
  };
  return (
    <div ref={ref} role="menu" aria-label={label} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[65] min-w-[220px] py-1 bg-bg border border-line-strong rounded-sm shadow-lg text-[13.5px]" style={pos}>
      {items.map((it, i) => it === "separator" ? <div key={`sep${i}`} role="separator" className="my-1 border-t border-line" /> : (
        <button key={it.key} type="button" role="menuitem" disabled={it.disabled} tabIndex={-1}
          onClick={() => finish(it.onSelect)}
          className="w-full h-9 px-3 flex items-center gap-2.5 text-left hover:bg-surface focus:bg-surface focus:outline-none disabled:opacity-45">
          <span className="w-4 shrink-0 text-muted" aria-hidden>{it.icon}</span>
          <span className="flex-1">{it.label}</span>
          {it.hint && <span className="text-[12px] text-muted">{it.hint}</span>}
        </button>
      ))}
    </div>
  );
}

/** Copies text to the clipboard with a toast. Only for text already visible to the user inside the app. */
export function copyText(text: string, what = "Text") {
  if (!navigator.clipboard) { toast.error("Copying is not available in this browser"); return; }
  navigator.clipboard.writeText(text).then(() => toast.ok(`${what} copied`), () => toast.error("Copy failed"));
}

/** Small sentence-case heading for sub-sections inside panels and forms. */
export const SubHeading = ({ children, className }: { children: ReactNode; className?: string }) => (
  <h3 className={cx("text-[13.5px] font-semibold text-ink mb-1.5", className)}>{children}</h3>
);

/** Read-only in-browser preview. Never executes files: PDFs in a sandboxed iframe, images, plain text. */
export function FilePreview({ file }: { file: any }) {
  const ext = (file.extension ?? "").toLowerCase();
  const url = `/api/files/${file.id}/preview`;
  const isText = ["txt", "csv", "md"].includes(ext);
  const allowed = !!file.previewable && !!file.actions?.includes("preview");
  const text = useQuery({ queryKey: ["file-preview-text", file.id], queryFn: () => get<string>(`/files/${file.id}/preview`), enabled: isText && allowed });
  if (!file.previewable) return <Empty icon={<FileTypeTile f={file} size={32} />}>No in-browser preview for .{ext || "?"} files. Download it and open it in its native application.</Empty>;
  if (!file.actions?.includes("preview")) return <Empty>You do not have preview permission for this file.</Empty>;
  if (ext === "pdf") return <iframe title={`Preview of ${file.name}`} src={url} className="w-full h-[460px] border border-line bg-surface rounded-sm" />;
  if (IMAGE_PREVIEW_EXT.includes(ext))
    return <img src={url} alt={file.name} className="max-w-full max-h-[460px] border border-line bg-surface mx-auto rounded-sm" />;
  if (isText) {
    if (text.isLoading) return <Spinner />;
    if (text.error) return <ErrorBox error={text.error} />;
    const body = typeof text.data === "string" ? text.data : JSON.stringify(text.data, null, 2);
    if (ext === "csv") {
      const rows = body.split(/\r?\n/).filter(Boolean).slice(0, 200).map((l) => l.split(","));
      return (
        <div className="overflow-auto max-h-[460px] border border-line rounded-sm">
          <table className="ds"><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => i === 0 ? <th key={j}>{c}</th> : <td key={j}>{c}</td>)}</tr>)}</tbody></table>
        </div>
      );
    }
    return <pre className="text-[12.5px] font-mono whitespace-pre-wrap break-words border border-line bg-surface p-3 max-h-[460px] overflow-auto rounded-sm">{body}</pre>;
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
    <div className="space-y-3">
      <fieldset>
        <legend className="text-[13px] font-medium mb-1">Requested permissions</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {["view", "preview", "download", "revise"].map((a) => (
            <Checkbox key={a} label={sentence(a)} checked={actions.includes(a)}
              onChange={(v) => setActions(v ? [...actions, a] : actions.filter((x) => x !== a))} />
          ))}
        </div>
      </fieldset>
      <Field label="Reason" optional><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why do you need this file?" /></Field>
      <Button variant="primary" disabled={!actions.length} loading={m.isPending} onClick={() => m.mutate()}>Request access</Button>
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
    <div className="space-y-4">
      {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={list.error} /> : (
        (list.data ?? []).length === 0 ? <Empty>No explicit grants. Access comes from project management and task assignments.</Empty> : (
          <div className="border border-line rounded-sm overflow-x-auto">
            <table className="ds">
              <thead><tr><th>Principal</th><th>Effect</th><th>Actions</th><th>Source</th><th><span className="sr-only">Revoke</span></th></tr></thead>
              <tbody>
                {list.data!.map((g) => (
                  <tr key={g.id}>
                    <td>{g.principal_label}<div className="text-[12px] text-muted">by {g.granted_by_name || "—"}{g.note ? ` · ${g.note}` : ""}</div></td>
                    <td><Badge tone={g.effect === "deny" ? "danger" : "ok"}>{g.effect === "deny" ? "Deny" : "Allow"}</Badge></td>
                    <td className="text-[12.5px]">{(g.actions ?? []).map(sentence).join(", ")}</td>
                    <td className="text-[12.5px]">{g.inherited ? <span title={g.rel_path || "/"}>Inherited from {g.rel_path || "storage root"}</span> : "This item"}</td>
                    <td className="text-right">{!g.inherited && (
                      <IconButton label="Revoke permission" tipPos="left" className="h-8 w-8 text-danger" disabled={revoke.isPending}
                        onClick={() => revoke.mutate(g.id)}><Trash2 size={14} /></IconButton>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      <section className="border border-line rounded-sm p-4 space-y-3">
        <SubHeading className="!mb-0">Add grant or restriction</SubHeading>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Principal type">
            <Select value={ptype} onChange={(e) => { setPtype(e.target.value); setPid(null); setPval(""); }} options={PRINCIPAL_TYPES} />
          </Field>
          <Field label="Effect">
            <Select value={effect} onChange={(e) => setEffect(e.target.value)} options={[{ value: "allow", label: "Allow" }, { value: "deny", label: "Deny (restriction)" }]} />
          </Field>
          {ptype === "user" && <Field label="User" required className="col-span-2"><UserSelect value={pid} onChange={setPid} /></Field>}
          {(ptype === "project_team" || ptype === "project_role") && <Field label="Project" required className={ptype === "project_team" ? "col-span-2" : ""}><ProjectSelect value={pid} onChange={setPid} /></Field>}
          {ptype === "project_role" && <Field label="Project role" required><Select value={pval} onChange={(e) => setPval(e.target.value)} options={PROJECT_ROLES} placeholder="Select role…" /></Field>}
          {ptype === "department" && (
            <Field label="Department" required className="col-span-2">
              <Select value={pid ?? ""} onChange={(e) => setPid(e.target.value ? Number(e.target.value) : null)}
                options={(deps.data ?? []).map((d) => ({ value: d.id, label: d.name }))} placeholder="Select department…" />
            </Field>
          )}
          {ptype === "role" && (
            <Field label="System role" required className="col-span-2">
              <Select value={pval} onChange={(e) => setPval(e.target.value)} options={(roles.data ?? []).map((r) => ({ value: r.key, label: r.name }))} placeholder="Select role…" />
            </Field>
          )}
        </div>
        <fieldset>
          <legend className="text-[13px] font-medium mb-1">Actions</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {FILE_ACTIONS.map((a) => (
              <Checkbox key={a} label={sentence(a)} checked={acts.includes(a)} onChange={(v) => setActs(v ? [...acts, a] : acts.filter((x) => x !== a))} />
            ))}
          </div>
          {acts.includes("manage") && <div className="text-[12.5px] text-warn mt-1">“Manage” implies every other action, including managing permissions.</div>}
        </fieldset>
        <Field label="Note" optional><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {isFolder && <div className="text-[12.5px] text-muted">Folder grants apply to everything inside the folder. Deny restrictions override broader grants.</div>}
        <Button variant="primary" disabled={!ready} loading={grant.isPending} onClick={() => grant.mutate()}>
          {effect === "deny" ? "Add restriction" : "Grant access"}
        </Button>
      </section>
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
  const busy = (id: number, approve: boolean) => decide.isPending && decide.variables?.id === id && decide.variables?.approve === approve;
  return (
    <div className="border border-line rounded-sm overflow-x-auto">
      <table className="ds">
        <thead><tr><th>Requested by</th><th>File</th><th>Actions</th><th>Reason</th><th>Requested</th><th><span className="sr-only">Decision</span></th></tr></thead>
        <tbody>
          {q.data.map((r) => (
            <tr key={r.id}>
              <td>{r.user?.name}</td>
              <td><button className="hover:underline text-left inline-flex items-center gap-1.5" onClick={() => onOpenFile(r.file.id)} title={r.file.rel_path}>
                <FileIcon f={r.file} />{r.file.name}</button></td>
              <td className="text-[12.5px]">{(r.actions ?? []).map(sentence).join(", ")}</td>
              <td className="text-[12.5px]">{r.reason || "—"}</td>
              <td className="num whitespace-nowrap">{fmtDateTime(r.created_at)}</td>
              <td className="whitespace-nowrap text-right space-x-1">
                <Button size="sm" variant="primary" loading={busy(r.id, true)} disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, approve: true })}>Approve</Button>
                <Button size="sm" loading={busy(r.id, false)} disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, approve: false })}>Decline</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
