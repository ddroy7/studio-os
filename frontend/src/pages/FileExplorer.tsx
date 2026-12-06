import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, HardDrive, Search, Shield } from "lucide-react";
import { get, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useProjectsBrief } from "../components/pickers";
import { Badge, Button, DataTable, ErrorBox, Input, Modal, PageHeader, Spinner, Status, Tabs, cx, fmtDateTime,
  fmtSize, titleCase, type Column } from "../components/ui";
import { AccessRequests, FileIcon, PermissionsPanel } from "./files/common";
import { FileDetailPanel } from "./files/FileDetailPanel";

type View = "browse" | "search" | "recent" | "favorites" | "project" | "requests";

export default function FileExplorer() {
  const [sp, setSp] = useSearchParams();
  const { has } = useAuth();
  const rootId = sp.get("root") ? Number(sp.get("root")) : null;
  const path = sp.get("path") ?? "";
  const fileId = sp.get("file") ? Number(sp.get("file")) : null;
  const projectId = sp.get("project") ? Number(sp.get("project")) : null;
  const q = sp.get("q") ?? "";
  const view: View = (sp.get("view") as View) || (q ? "search" : projectId ? "project" : "browse");
  const [search, setSearch] = useState(q);
  const [permTarget, setPermTarget] = useState<{ rootId: number; relPath: string; name: string } | null>(null);

  const set = (patch: Record<string, string | number | null | undefined>) => {
    const n = new URLSearchParams(sp);
    Object.entries(patch).forEach(([k, v]) => (v === null || v === undefined || v === "" ? n.delete(k) : n.set(k, String(v))));
    setSp(n);
  };

  const roots = useQuery({ queryKey: ["files", "roots"], queryFn: () => get<any[]>("/files/roots") });
  // auto-select the first root when browsing with nothing selected
  useEffect(() => {
    if (view === "browse" && !rootId && roots.data?.length) set({ root: roots.data[0].id });
  }, [view, rootId, roots.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const treeQ = useQuery({
    queryKey: ["files", "tree", rootId, path],
    queryFn: () => get<any>(`/files/tree${qs({ root_id: rootId, path })}`),
    enabled: view === "browse" && !!rootId,
  });
  const searchQ = useQuery({
    queryKey: ["files", "search", q],
    queryFn: () => get<any[]>(`/files${qs({ q, limit: 300 })}`),
    enabled: view === "search" && q.length > 0,
  });
  const projectQ = useQuery({
    queryKey: ["files", "project", projectId],
    queryFn: () => get<any[]>(`/files${qs({ project_id: projectId, limit: 500 })}`),
    enabled: view === "project" && !!projectId,
  });
  const recentQ = useQuery({ queryKey: ["files", "recent"], queryFn: () => get<any[]>("/files/recent"), enabled: view === "recent" });
  const favQ = useQuery({ queryKey: ["file-favorites"], queryFn: () => get<any[]>("/files/favorites"), enabled: view === "favorites" });
  const reqQ = useQuery({ queryKey: ["access-requests"], queryFn: () => get<any[]>("/files/access-requests/pending") });
  const showRequests = has("files.admin") || (reqQ.data?.length ?? 0) > 0;

  const projects = useProjectsBrief();
  const projById = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p])), [projects.data]);

  const active = view === "browse" ? treeQ : view === "search" ? searchQ : view === "project" ? projectQ : view === "recent" ? recentQ : favQ;
  const rows: any[] = view === "browse" ? treeQ.data?.items ?? [] : ((active.data as any[]) ?? []);

  const open = (r: any) => {
    if (r.is_dir) set({ view: null, q: null, project: null, root: r.root_id, path: r.rel_path });
    else set({ file: r.id });
  };

  const columns: Column<any>[] = [
    {
      key: "name", label: "Name", sort: (r) => `${r.is_dir ? 0 : 1}${r.name.toLowerCase()}`,
      render: (r) => (
        <span className="flex items-center gap-1.5 min-w-0">
          <FileIcon f={r} />
          <span className={cx("truncate", r.is_dir && "font-medium")} title={r.rel_path}>{r.name}</span>
          {r.is_dir && (r.actions ?? []).includes("manage") && (
            <button aria-label={`Permissions for ${r.name}`} title="Folder permissions" className="p-0.5 hover:bg-surface-2 ml-auto"
              onClick={(e) => { e.stopPropagation(); setPermTarget({ rootId: r.root_id, relPath: r.rel_path, name: r.name }); }}>
              <Shield size={12} />
            </button>
          )}
        </span>
      ),
    },
    { key: "category", label: "Type", render: (r) => r.is_dir ? "Folder" : <span>{titleCase(r.category)} <span className="text-muted">{r.extension}</span></span> },
    { key: "size", label: "Size", className: "num text-right", render: (r) => r.is_dir ? "—" : fmtSize(r.size) },
    { key: "modified", label: "Modified", className: "num whitespace-nowrap", render: (r) => fmtDateTime(r.modified) },
    { key: "revision", label: "Rev", render: (r) => r.revision || "—" },
    { key: "project_id", label: "Project", sort: (r) => projById.get(r.project_id)?.code ?? "",
      render: (r) => r.project_id ? (projById.get(r.project_id)?.code ?? `#${r.project_id}`) : "—" },
    { key: "status", label: "Status", render: (r) => (
      <span className="flex gap-1">
        {r.status !== "active" && <Status value={r.status} />}
        {r.last_change && r.last_change !== "unchanged" && r.status === "active" && <Badge tone="muted">{r.last_change}</Badge>}
        {r.review_status && <Status value={r.review_status === "for_review" ? "under_review" : r.review_status} />}
      </span>
    ) },
  ];

  const tabs: { key: View; label: string; count?: number }[] = [
    { key: "browse", label: "Browse" },
    ...(q ? [{ key: "search" as View, label: `Search “${q}”` }] : []),
    ...(projectId ? [{ key: "project" as View, label: `Project ${projById.get(projectId)?.code ?? ""}` }] : []),
    { key: "recent", label: "Recent" },
    { key: "favorites", label: "Favorites" },
    ...(showRequests ? [{ key: "requests" as View, label: "Access requests", count: reqQ.data?.length }] : []),
  ];

  const crumbs = treeQ.data?.breadcrumbs ?? [];
  return (
    <div className="flex flex-col h-full min-h-0">
      <PageHeader title="Files" subtitle="Indexed project storage — read-only. Original files are never moved, renamed or modified."
        actions={
          <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); set({ q: search.trim(), view: search.trim() ? "search" : null }); }}>
            <Input aria-label="Search files" placeholder="Search authorized files…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
            <Button type="submit" icon={<Search size={13} />}>Search</Button>
          </form>
        } />
      <div className="flex-1 min-h-0 grid" style={{ gridTemplateColumns: fileId ? "220px minmax(0,1fr) 420px" : "220px minmax(0,1fr)" }}>
        {/* left: tree */}
        <nav className="border-r border-line overflow-y-auto py-2 text-[12.5px]" aria-label="Folders">
          {roots.isLoading && <div className="px-3"><Spinner /></div>}
          {roots.error && <div className="px-3"><ErrorBox error={roots.error} /></div>}
          {roots.data?.length === 0 && <div className="px-3 text-muted text-[12px]">No storage you can access yet.</div>}
          {roots.data?.map((r) => (
            <RootNode key={r.id} root={r} selRoot={view === "browse" ? rootId : null} selPath={path}
              onOpen={(p) => set({ view: null, q: null, root: r.id, path: p })} />
          ))}
        </nav>

        {/* center: list */}
        <section className="min-w-0 overflow-y-auto">
          <div className="px-4 pt-2"><Tabs tabs={tabs} value={view} onChange={(k) => set({ view: k === "browse" ? null : k })} /></div>
          <div className="p-4 space-y-3">
            {view === "browse" && crumbs.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <nav aria-label="Folder path" className="flex items-center gap-1 text-[12.5px] flex-wrap flex-1">
                  {crumbs.map((c: any, i: number) => (
                    <span key={c.path} className="flex items-center gap-1">
                      {i > 0 && <ChevronRight size={12} className="text-muted" />}
                      <button className={cx("hover:underline", i === crumbs.length - 1 && "font-semibold")} onClick={() => set({ path: c.path || null })}>{c.name}</button>
                    </span>
                  ))}
                </nav>
                {has("files.admin") && rootId && !path && (
                  <Button size="sm" icon={<Shield size={12} />} onClick={() => setPermTarget({ rootId, relPath: "", name: treeQ.data?.root?.name ?? "Storage root" })}>Root permissions</Button>
                )}
              </div>
            )}
            {view === "requests" ? <AccessRequests onOpenFile={(id) => set({ file: id })} /> : (
              active.isLoading ? <Spinner /> : active.error ? <ErrorBox error={active.error} /> : (
                <DataTable rows={rows} columns={columns} onRowClick={open} filter
                  empty={view === "browse" ? "This folder is empty or you have no access to its contents."
                    : view === "favorites" ? "No favorites yet. Use the star in the file panel." : "No files found."} />
              )
            )}
            {view === "search" && rows.length >= 300 && <div className="text-[11px] text-muted">Showing the first 300 matches. Refine your search.</div>}
          </div>
        </section>

        {fileId && <FileDetailPanel key={fileId} fileId={fileId} onClose={() => set({ file: null })} onSelect={(id) => set({ file: id })} />}
      </div>

      <Modal open={!!permTarget} onClose={() => setPermTarget(null)} title={`Permissions — ${permTarget?.name ?? ""}`} wide>
        {permTarget && <PermissionsPanel rootId={permTarget.rootId} relPath={permTarget.relPath} isFolder />}
      </Modal>
    </div>
  );
}

function RootNode({ root, selRoot, selPath, onOpen }: { root: any; selRoot: number | null; selPath: string; onOpen: (p: string) => void }) {
  const [open, setOpen] = useState(selRoot === root.id);
  useEffect(() => { if (selRoot === root.id) setOpen(true); }, [selRoot, root.id]);
  const selected = selRoot === root.id && selPath === "";
  return (
    <div>
      <div className={cx("flex items-center gap-1 px-2 h-7 hover:bg-surface", selected && "bg-surface-2 font-semibold")}>
        <button aria-label={open ? "Collapse" : "Expand"} onClick={() => setOpen(!open)} className="p-0.5">
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
        <button className="flex items-center gap-1.5 flex-1 min-w-0 text-left" onClick={() => { setOpen(true); onOpen(""); }}>
          <HardDrive size={13} className="text-muted shrink-0" /><span className="truncate">{root.name}</span>
        </button>
        {root.status !== "online" && <Status value={root.status} />}
      </div>
      {open && <FolderChildren rootId={root.id} path="" depth={1} selRoot={selRoot} selPath={selPath} onOpen={onOpen} />}
    </div>
  );
}

function FolderChildren({ rootId, path, depth, selRoot, selPath, onOpen }: {
  rootId: number; path: string; depth: number; selRoot: number | null; selPath: string; onOpen: (p: string) => void;
}) {
  const q = useQuery({ queryKey: ["files", "tree", rootId, path], queryFn: () => get<any>(`/files/tree${qs({ root_id: rootId, path })}`) });
  if (q.isLoading) return <div className="text-muted text-[11px] py-1" style={{ paddingLeft: depth * 14 + 8 }}>…</div>;
  if (q.error) return null;
  const dirs = (q.data?.items ?? []).filter((x: any) => x.is_dir);
  return <>{dirs.map((d: any) => <FolderNode key={d.id} d={d} depth={depth} selRoot={selRoot} selPath={selPath} onOpen={onOpen} />)}</>;
}

function FolderNode({ d, depth, selRoot, selPath, onOpen }: { d: any; depth: number; selRoot: number | null; selPath: string; onOpen: (p: string) => void }) {
  const onSelPath = selRoot === d.root_id && (selPath === d.rel_path || selPath.startsWith(d.rel_path + "/"));
  const [open, setOpen] = useState(onSelPath);
  useEffect(() => { if (onSelPath) setOpen(true); }, [onSelPath]);
  const selected = selRoot === d.root_id && selPath === d.rel_path;
  return (
    <div>
      <div className={cx("flex items-center gap-1 h-7 pr-2 hover:bg-surface", selected && "bg-surface-2 font-semibold")} style={{ paddingLeft: depth * 14 + 8 }}>
        <button aria-label={open ? "Collapse" : "Expand"} onClick={() => setOpen(!open)} className="p-0.5">
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
        <button className="flex items-center gap-1.5 flex-1 min-w-0 text-left" onClick={() => onOpen(d.rel_path)} title={d.rel_path}>
          <FileIcon f={d} size={13} /><span className="truncate">{d.name}</span>
        </button>
      </div>
      {open && <FolderChildren rootId={d.root_id} path={d.rel_path} depth={depth + 1} selRoot={selRoot} selPath={selPath} onOpen={onOpen} />}
    </div>
  );
}

