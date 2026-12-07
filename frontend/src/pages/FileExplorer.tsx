/**
 * File explorer — Windows-Explorer-like browser over the indexed (read-only) project storage.
 * Left: quick access, projects and storage-location folder tree in a resizable pane.
 * Centre: breadcrumbs, list (sortable) or grid view, right-click / "More actions" menu with non-destructive actions only.
 * Right: file details (?file=<id> deep link; ?ftab=<tab> selects the panel tab).
 * The browser never sees paths outside the authorised storage locations: everything comes from /files/* endpoints,
 * which apply the permission checks server-side.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent, type MouseEvent as RMouseEvent, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsUpDown, Clock, Copy, Download, FolderKanban, FolderOpen,
  HardDrive, History, Info, KeyRound, LayoutGrid, List, MoreHorizontal, Search, Send, Shield, Star, Eye, Inbox, SearchX } from "lucide-react";
import { download, get, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useProjectsBrief } from "../components/pickers";
import { Badge, Button, Empty, ErrorBox, IconButton, Input, Modal, PageHeader, Segmented, Spinner, Status, cx, fmtDate, fmtDateTime,
  fmtSize, sentence } from "../components/ui";
import { AccessRequests, ContextMenu, FileIcon, FileTypeTile, IMAGE_PREVIEW_EXT, PermissionsPanel, RequestAccessForm, Resizer,
  copyText, fileKind, useStoredState, useStoredWidth, type MenuItem } from "./files/common";
import { FileDetailPanel, type FileTabKey } from "./files/FileDetailPanel";

type View = "browse" | "search" | "recent" | "favorites" | "project" | "requests";
type Mode = "list" | "grid";
type SortKey = "name" | "type" | "size" | "modified" | "revision" | "status" | "project";
const FILE_TABS: FileTabKey[] = ["details", "preview", "versions", "comments", "permissions", "activity"];

export default function FileExplorer() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { has } = useAuth();
  const rootId = sp.get("root") ? Number(sp.get("root")) : null;
  const path = sp.get("path") ?? "";
  const fileId = sp.get("file") ? Number(sp.get("file")) : null;
  const ftabRaw = sp.get("ftab") as FileTabKey | null;
  const ftab: FileTabKey = ftabRaw && FILE_TABS.includes(ftabRaw) ? ftabRaw : "details";
  const projectId = sp.get("project") ? Number(sp.get("project")) : null;
  const q = sp.get("q") ?? "";
  const view: View = (sp.get("view") as View) || (q ? "search" : projectId ? "project" : "browse");
  const [search, setSearch] = useState(q);
  useEffect(() => setSearch(q), [q]);
  const [permTarget, setPermTarget] = useState<{ rootId: number; relPath: string; name: string } | null>(null);
  const [requestFor, setRequestFor] = useState<any>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; row: any; returnFocus?: HTMLElement | null } | null>(null);
  const [mode, setMode] = useStoredState<Mode>("studioos.files.view", "list", (v) => v === "list" || v === "grid");
  const [treeW, setTreeW, treeLim] = useStoredWidth("studioos.files.treeWidth", 260, 190, 460);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "name", dir: 1 });

  const set = (patch: Record<string, string | number | null | undefined>, replace = false) => {
    const n = new URLSearchParams(sp);
    Object.entries(patch).forEach(([k, v]) => (v === null || v === undefined || v === "" ? n.delete(k) : n.set(k, String(v))));
    setSp(n, { replace });
  };
  // a new location starts unfiltered, sorted the natural way for that view
  useEffect(() => { setFilter(""); setSort(view === "recent" ? { key: "modified", dir: -1 } : { key: "name", dir: 1 }); }, [view, rootId, path, projectId, q]);

  const roots = useQuery({ queryKey: ["files", "roots"], queryFn: () => get<any[]>("/files/roots") });
  const rootName = (id: number) => roots.data?.find((r) => r.id === id)?.name ?? "";
  // auto-select the first root when browsing with nothing selected
  useEffect(() => {
    if (view === "browse" && !rootId && roots.data?.length) set({ root: roots.data[0].id }, true);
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
  const showProjectCol = view !== "project";

  const shown = useMemo(() => {
    const fl = filter.trim().toLowerCase();
    let r = fl ? rows.filter((x) => x.name.toLowerCase().includes(fl)) : rows;
    const statusKey = (x: any) => `${x.status !== "active" ? x.status : ""}${x.review_status ?? ""}`;
    const getters: Record<SortKey, (x: any) => string | number> = {
      name: (x) => x.name.toLowerCase(), type: (x) => fileKind(x).label + fileKind(x).ext, size: (x) => x.size ?? 0,
      modified: (x) => x.modified ?? "", revision: (x) => x.revision ?? "", status: statusKey,
      project: (x) => projById.get(x.project_id)?.code ?? "",
    };
    const g = getters[sort.key];
    r = [...r].sort((a, b) => {
      if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1; // folders first, like Explorer
      const va = g(a), vb = g(b);
      return (va > vb ? 1 : va < vb ? -1 : 0) * sort.dir;
    });
    return r;
  }, [rows, filter, sort, projById]);

  const open = (r: any) => {
    if (r.is_dir) set({ view: null, q: null, project: null, root: r.root_id, path: r.rel_path || null });
    else set({ file: r.id, ftab: null });
  };
  const locationText = (r: any) => `${rootName(r.root_id) || "Storage"} / ${r.rel_path}`;

  const menuItems = (r: any): MenuItem[] => {
    const acts: string[] = r.actions ?? [];
    const can = (a: string) => acts.includes(a);
    if (r.is_dir) {
      return [
        { key: "open", label: "Open folder", icon: <FolderOpen size={15} />, onSelect: () => open(r) },
        "separator",
        { key: "copy-name", label: "Copy name", icon: <Copy size={15} />, onSelect: () => copyText(r.name, "Name") },
        { key: "copy-loc", label: "Copy location", icon: <Copy size={15} />, onSelect: () => copyText(locationText(r), "Location") },
        ...(can("manage") ? ["separator" as const, { key: "perms", label: "Folder permissions", icon: <Shield size={15} />,
          onSelect: () => setPermTarget({ rootId: r.root_id, relPath: r.rel_path, name: r.name }) }] : []),
      ];
    }
    const missing = ["preview", "download"].filter((a) => !can(a));
    return [
      { key: "details", label: "Open details", icon: <Info size={15} />, onSelect: () => set({ file: r.id, ftab: null }) },
      ...(r.previewable && can("preview") ? [{ key: "preview", label: "Preview", icon: <Eye size={15} />, onSelect: () => set({ file: r.id, ftab: "preview" }) }] : []),
      { key: "versions", label: "Show versions", icon: <History size={15} />, onSelect: () => set({ file: r.id, ftab: "versions" }) },
      ...((can("download") || can("share")) ? ["separator" as const] : []),
      ...(can("download") ? [{ key: "download", label: "Download", icon: <Download size={15} />, onSelect: () => download(`/files/${r.id}/download`) }] : []),
      ...((can("share") || can("download")) ? [{ key: "send", label: "Send via transfer", icon: <Send size={15} />, onSelect: () => nav(`/transfers?compose=1&file=${r.id}`) }] : []),
      "separator",
      { key: "copy-name", label: "Copy name", icon: <Copy size={15} />, onSelect: () => copyText(r.name, "Name") },
      { key: "copy-loc", label: "Copy location", icon: <Copy size={15} />, onSelect: () => copyText(locationText(r), "Location") },
      ...(missing.length ? ["separator" as const, { key: "request", label: "Request access…", icon: <KeyRound size={15} />, onSelect: () => setRequestFor(r) }] : []),
    ];
  };
  const openMenuAt = (e: RMouseEvent, r: any) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, row: r, returnFocus: e.currentTarget as HTMLElement });
  };
  const openMenuFrom = (el: HTMLElement, r: any) => {
    const b = el.getBoundingClientRect();
    setMenu({ x: b.left, y: b.bottom + 4, row: r, returnFocus: el });
  };

  // ------------------------------------------------------------ location (breadcrumbs)
  const crumbs: { label: string; icon?: ReactNode; onClick?: () => void }[] =
    view === "browse" ? (treeQ.data?.breadcrumbs ?? []).map((c: any, i: number, all: any[]) => ({
      label: c.name, icon: i === 0 ? <HardDrive size={14} aria-hidden /> : undefined,
      onClick: i < all.length - 1 ? () => set({ path: c.path || null }) : undefined,
    }))
    : view === "search" ? [{ label: "Search results", icon: <Search size={14} aria-hidden /> }, { label: `“${q}”` }]
    : view === "project" ? [{ label: "Projects", icon: <FolderKanban size={14} aria-hidden /> },
        { label: projectId ? `${projById.get(projectId)?.code ?? `Project #${projectId}`}${projById.get(projectId) ? ` · ${projById.get(projectId)!.name}` : ""}` : "" }]
    : [{ label: "Quick access", icon: <Star size={14} aria-hidden /> },
        { label: view === "recent" ? "Recent" : view === "favorites" ? "Favorites" : "Access requests" }];

  const colHead = (key: SortKey, label: string, cls?: string, right?: boolean) => {
    const on = sort.key === key;
    return (
      <th className={cx(right && "text-right", cls)} aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <button type="button" className={cx("inline-flex items-center gap-1 hover:text-ink", on && "text-ink", right && "flex-row-reverse")}
          onClick={() => setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: key === "modified" ? -1 : 1 }))}>
          {label}
          {on ? (sort.dir === 1 ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />) : <ChevronsUpDown size={12} className="opacity-40" aria-hidden />}
        </button>
      </th>
    );
  };
  const rowKeys = (e: RKeyboardEvent<HTMLElement>, r: any) => {
    const el = e.currentTarget;
    if (e.key === "Enter") { e.preventDefault(); open(r); }
    else if (e.key === "ArrowDown") { e.preventDefault(); (el.nextElementSibling as HTMLElement | null)?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); (el.previousElementSibling as HTMLElement | null)?.focus(); }
    else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); openMenuFrom(el, r); }
  };
  const statusCell = (r: any) => (
    <span className="flex gap-1 flex-wrap">
      {r.status !== "active" && <Status value={r.status} />}
      {r.last_change && r.last_change !== "unchanged" && r.status === "active" && <Badge tone="muted">{sentence(r.last_change)}</Badge>}
      {r.review_status && <Status value={r.review_status === "for_review" ? "under_review" : r.review_status} />}
    </span>
  );
  const moreBtn = (r: any) => (
    <IconButton label={`More actions for ${r.name}`} tipPos="left" className="h-8 w-8" aria-haspopup="menu"
      onClick={(e) => { e.stopPropagation(); openMenuFrom(e.currentTarget, r); }} onKeyDown={(e) => e.stopPropagation()}>
      <MoreHorizontal size={16} />
    </IconButton>
  );

  const listView = (
    <div className="@container border border-line rounded-sm overflow-auto" style={{ maxHeight: "calc(100vh - 230px)" }}>
      <table className="ds" aria-label="Files and folders">
        <thead>
          <tr>
            {colHead("name", "Name", "w-[40%]")}
            {colHead("type", "Type", "hidden @3xl:table-cell")}
            {colHead("size", "Size", undefined, true)}
            {colHead("modified", "Modified")}
            {colHead("revision", "Revision", "hidden @xl:table-cell")}
            {colHead("status", "Status", "hidden @lg:table-cell")}
            {showProjectCol && colHead("project", "Project", "hidden @4xl:table-cell")}
            <th className="w-10"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => {
            const k = fileKind(r);
            const sel = !r.is_dir && r.id === fileId;
            return (
              <tr key={`${r.is_dir ? "d" : "f"}${r.id}`} tabIndex={0} aria-current={sel || undefined} onClick={() => open(r)} onKeyDown={(e) => rowKeys(e, r)}
                onContextMenu={(e) => openMenuAt(e, r)} className={cx("cursor-pointer focus-visible:outline-2", sel && "[&>td]:!bg-surface-2")}>
                <td className="max-w-0">
                  <span className="flex items-center gap-2 min-w-0">
                    <FileIcon f={r} size={17} />
                    <span className={cx("truncate", r.is_dir && "font-medium")} title={r.rel_path}>{r.name}</span>
                    {r.is_dir && (r.actions ?? []).includes("manage") && (
                      <IconButton label={`Permissions for ${r.name}`} className="h-7 w-7 ml-auto shrink-0" tipPos="left"
                        onClick={(e) => { e.stopPropagation(); setPermTarget({ rootId: r.root_id, relPath: r.rel_path, name: r.name }); }}
                        onKeyDown={(e) => e.stopPropagation()}>
                        <Shield size={13} />
                      </IconButton>
                    )}
                  </span>
                </td>
                <td className="hidden @3xl:table-cell whitespace-nowrap text-muted">{k.label}{k.ext && <span className="ml-1.5 text-[12px]">{k.ext}</span>}</td>
                <td className="text-right num whitespace-nowrap">{r.is_dir ? "—" : fmtSize(r.size)}</td>
                <td className="num whitespace-nowrap">{fmtDateTime(r.modified)}</td>
                <td className="hidden @xl:table-cell">{r.revision || "—"}</td>
                <td className="hidden @lg:table-cell">{statusCell(r)}</td>
                {showProjectCol && <td className="hidden @4xl:table-cell whitespace-nowrap">{r.project_id ? (projById.get(r.project_id)?.code ?? `#${r.project_id}`) : "—"}</td>}
                <td className="text-right !py-0">{moreBtn(r)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const gridView = (
    <ul className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(156px,1fr))]" aria-label="Files and folders">
      {shown.map((r) => {
        const k = fileKind(r);
        const sel = !r.is_dir && r.id === fileId;
        return (
          <li key={`${r.is_dir ? "d" : "f"}${r.id}`} onContextMenu={(e) => openMenuAt(e, r)}
            className={cx("group relative border rounded-sm bg-bg hover:border-line-strong", sel ? "border-ink" : "border-line")}>
            <button type="button" onClick={() => open(r)} aria-current={sel || undefined}
              onKeyDown={(e) => { if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); openMenuFrom(e.currentTarget, r); } }}
              className="w-full text-left focus-visible:outline-2" title={r.rel_path}>
              <span className="flex items-center justify-center aspect-[4/3] bg-surface border-b border-line overflow-hidden rounded-t-sm">
                <Thumb f={r} />
              </span>
              <span className="block px-2.5 py-2">
                <span className={cx("block text-[13px] leading-snug line-clamp-2 break-words", r.is_dir && "font-medium")}>{r.name}</span>
                <span className="block text-[12px] text-muted mt-0.5 truncate">
                  {r.is_dir ? "Folder" : [k.ext || k.label, fmtSize(r.size), r.revision && `Rev ${r.revision}`].filter(Boolean).join(" · ")}
                </span>
                <span className="block text-[12px] text-muted num">{fmtDate(r.modified)}</span>
                {(r.status !== "active" || r.review_status) && <span className="block mt-1">{statusCell(r)}</span>}
              </span>
            </button>
            <div className="absolute top-1 right-1 bg-bg/90 rounded-sm opacity-70 group-hover:opacity-100 focus-within:opacity-100">{moreBtn(r)}</div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex flex-col h-full min-h-0">
      <PageHeader title="Files" subtitle="Indexed project storage — read-only. Original files are never moved, renamed or modified."
        actions={
          <form role="search" className="flex gap-2" onSubmit={(e) => { e.preventDefault(); set({ q: search.trim(), view: search.trim() ? "search" : null }); }}>
            <Input aria-label="Search files" placeholder="Search authorized files…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
            <Button type="submit" icon={<Search size={15} />}>Search</Button>
          </form>
        } />
      <div className="flex-1 min-h-0 flex">
        {/* left: navigation tree */}
        <nav className="shrink-0 overflow-y-auto py-3 text-[13.5px] bg-bg" style={{ width: treeW }} aria-label="Folders">
          <TreeGroup label="Quick access">
            <TreeLink icon={<Clock size={15} />} label="Recent" active={view === "recent"} onClick={() => set({ view: "recent" })} />
            <TreeLink icon={<Star size={15} />} label="Favorites" active={view === "favorites"} onClick={() => set({ view: "favorites" })} />
            {showRequests && <TreeLink icon={<Inbox size={15} />} label="Access requests" active={view === "requests"} count={reqQ.data?.length}
              onClick={() => set({ view: "requests" })} />}
            {q && <TreeLink icon={<Search size={15} />} label={`Search “${q}”`} active={view === "search"} onClick={() => set({ view: "search" })} />}
          </TreeGroup>
          {(projects.data ?? []).length > 0 && (
            <ProjectsGroup projects={projects.data!} activeId={view === "project" ? projectId : null}
              onOpen={(id) => set({ view: null, q: null, project: id })} />
          )}
          <TreeGroup label="Storage locations">
            {roots.isLoading && <div className="px-3"><Spinner /></div>}
            {roots.error && <div className="px-3"><ErrorBox error={roots.error} /></div>}
            {roots.data?.length === 0 && <div className="px-3 text-muted text-[12.5px]">No storage you can access yet.</div>}
            {roots.data?.map((r) => (
              <RootNode key={r.id} root={r} selRoot={view === "browse" ? rootId : null} selPath={path}
                onOpen={(p) => set({ view: null, q: null, project: null, root: r.id, path: p || null })} />
            ))}
          </TreeGroup>
        </nav>
        <div className="border-l border-line flex"><Resizer width={treeW} onChange={setTreeW} min={treeLim.min} max={treeLim.max} label="Resize folder pane" /></div>

        {/* centre: location + contents */}
        <section className="flex-1 min-w-0 flex flex-col min-h-0" aria-label="Folder contents">
          <div className="px-4 py-2.5 border-b border-line flex items-center gap-x-4 gap-y-2 flex-wrap min-h-[57px]">
            <nav aria-label="Location" className="flex-1 min-w-[min(100%,260px)] overflow-x-auto">
              <ol className="flex items-center gap-0.5 text-[13.5px] whitespace-nowrap">
                {crumbs.map((c, i) => (
                  <li key={i} className="flex items-center gap-0.5 shrink-0">
                    {i > 0 && <ChevronRight size={14} className="text-muted shrink-0" aria-hidden />}
                    {c.onClick ? (
                      <button type="button" className="inline-flex items-center gap-1.5 px-1.5 h-8 rounded-sm text-muted hover:text-ink hover:bg-surface" onClick={c.onClick}>
                        {c.icon}{c.label}
                      </button>
                    ) : (
                      <span className={cx("inline-flex items-center gap-1.5 px-1.5 h-8", i === crumbs.length - 1 ? "font-semibold text-ink" : "text-muted")}
                        aria-current={i === crumbs.length - 1 ? "location" : undefined}>{c.icon}{c.label}</span>
                    )}
                  </li>
                ))}
                {view !== "requests" && active.data && (
                  <li className="ml-2 shrink-0 text-[12.5px] text-muted num" aria-live="polite">
                    {filter ? `${shown.length} of ${rows.length}` : rows.length} {rows.length === 1 ? "item" : "items"}
                  </li>
                )}
              </ol>
            </nav>
            {view !== "requests" && (
              <div className="flex items-center gap-2 ml-auto">
                {has("files.admin") && view === "browse" && rootId && !path && (
                  <Button icon={<Shield size={15} />} onClick={() => setPermTarget({ rootId, relPath: "", name: treeQ.data?.root?.name ?? "Storage root" })}>Root permissions</Button>
                )}
                <Input aria-label="Filter items in this view by name" placeholder="Filter by name…" value={filter} onChange={(e) => setFilter(e.target.value)} className="!w-44" />
                <Segmented ariaLabel="View" value={mode} onChange={setMode} options={[
                  { key: "list", label: "List", icon: <List size={15} aria-hidden /> },
                  { key: "grid", label: "Grid", icon: <LayoutGrid size={15} aria-hidden /> },
                ]} />
              </div>
            )}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
            {view === "requests" ? <AccessRequests onOpenFile={(id) => set({ file: id, ftab: null })} /> : (
              active.isLoading ? <Spinner /> : active.error ? <ErrorBox error={active.error} /> : (
                shown.length === 0 ? (
                  <Empty icon={filter ? <SearchX size={22} /> : view === "favorites" ? <Star size={22} /> : <FolderOpen size={22} />}
                    action={filter ? <Button onClick={() => setFilter("")}>Clear filter</Button> : undefined}>
                    {filter ? `Nothing here matches “${filter}”.`
                      : view === "browse" ? "This folder is empty or you have no access to its contents."
                      : view === "favorites" ? "No favorites yet. Use the star in the file details panel."
                      : view === "project" ? "No files you can access are mapped to this project yet."
                      : "No files found."}
                  </Empty>
                ) : mode === "grid" ? gridView : listView
              )
            )}
            {view === "search" && rows.length >= 300 && <p className="text-[12.5px] text-muted">Showing the first 300 matches. Refine your search.</p>}
            {view !== "requests" && shown.length > 0 && (
              <p className="text-[12.5px] text-muted">Right-click an item, or use its “More actions” button, for downloads, transfers, versions and copying its name or location.</p>
            )}
          </div>
        </section>

        {fileId && (
          <div className="shrink-0 flex min-h-0" style={{ width: "clamp(320px, 28vw, 460px)" }}>
            <div className="flex-1 min-w-0 flex">
              <FileDetailPanel key={fileId} fileId={fileId} tab={ftab} onTabChange={(t) => set({ ftab: t === "details" ? null : t }, true)}
                onClose={() => set({ file: null, ftab: null })} onSelect={(id) => set({ file: id })} />
            </div>
          </div>
        )}
      </div>

      {menu && <ContextMenu label={`Actions for ${menu.row.name}`} at={menu} items={menuItems(menu.row)} onClose={() => setMenu(null)} />}

      <Modal open={!!permTarget} onClose={() => setPermTarget(null)} title={`Permissions — ${permTarget?.name ?? ""}`} wide>
        {permTarget && <PermissionsPanel rootId={permTarget.rootId} relPath={permTarget.relPath} isFolder />}
      </Modal>
      <Modal open={!!requestFor} onClose={() => setRequestFor(null)} title={`Request access — ${requestFor?.name ?? ""}`}>
        {requestFor && <RequestAccessForm fileId={requestFor.id} onDone={() => setRequestFor(null)}
          defaultActions={["preview", "download"].filter((a) => !(requestFor.actions ?? []).includes(a))} />}
      </Modal>
    </div>
  );
}

/**
 * Grid thumbnail. Only image formats the backend already serves inline (GET /files/{id}/preview, which enforces the
 * "preview" permission) are shown as real previews; everything else shows the type icon. Nothing is generated or faked.
 */
function Thumb({ f }: { f: any }) {
  const [failed, setFailed] = useState(false);
  const ext = String(f.extension ?? "").toLowerCase();
  const can = !f.is_dir && f.previewable && IMAGE_PREVIEW_EXT.includes(ext) && (f.actions ?? []).includes("preview");
  if (can && !failed) {
    return <img src={`/api/files/${f.id}/preview`} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)}
      className="w-full h-full object-cover" />;
  }
  return <FileTypeTile f={f} size={f.is_dir ? 44 : 38} />;
}

// ---------------------------------------------------------------- tree pieces
function TreeGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-4">
      <div className="px-3 mb-1 label-caps">{label}</div>
      <div>{children}</div>
    </div>
  );
}

function TreeLink({ icon, label, active, onClick, count }: { icon: ReactNode; label: string; active: boolean; onClick: () => void; count?: number }) {
  return (
    <button type="button" onClick={onClick} aria-current={active ? "page" : undefined}
      className={cx("w-full flex items-center gap-2 h-8 pl-3 pr-2 text-left hover:bg-surface", active && "bg-surface-2 font-semibold")}>
      <span className="text-muted shrink-0 w-4 flex justify-center" aria-hidden>{icon}</span>
      <span className="truncate flex-1">{label}</span>
      {!!count && <span className="text-[12px] num px-1.5 rounded-full bg-surface-2 text-muted" aria-label={`${count} pending`}>{count}</span>}
    </button>
  );
}

function ProjectsGroup({ projects, activeId, onOpen }: { projects: any[]; activeId: number | null; onOpen: (id: number) => void }) {
  const [open, setOpen] = useStoredState<boolean>("studioos.files.projectsOpen", false, (v) => typeof v === "boolean");
  const isOpen = open || activeId != null;
  return (
    <div className="mb-4">
      <button type="button" className="w-full flex items-center gap-1 px-3 mb-1 label-caps hover:text-ink" aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}>
        {isOpen ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}Projects
        <span className="ml-auto num normal-case tracking-normal font-normal">{projects.length}</span>
      </button>
      {isOpen && projects.map((p) => (
        <button key={p.id} type="button" onClick={() => onOpen(p.id)} aria-current={activeId === p.id ? "page" : undefined} title={`${p.code} · ${p.name}`}
          className={cx("w-full flex items-center gap-2 h-8 pl-3 pr-2 text-left hover:bg-surface", activeId === p.id && "bg-surface-2 font-semibold")}>
          <FolderKanban size={15} className="text-muted shrink-0" aria-hidden />
          <span className="truncate flex-1"><span className="num">{p.code}</span> <span className="text-muted font-normal">{p.name}</span></span>
        </button>
      ))}
    </div>
  );
}

const ROW = "flex items-center gap-1 h-8 pr-2 hover:bg-surface";
function Toggle({ open, name, onClick }: { open: boolean; name: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={`${open ? "Collapse" : "Expand"} ${name}`} aria-expanded={open} onClick={onClick}
      className="h-6 w-6 inline-flex items-center justify-center rounded-sm hover:bg-surface-2 shrink-0">
      {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
    </button>
  );
}

function RootNode({ root, selRoot, selPath, onOpen }: { root: any; selRoot: number | null; selPath: string; onOpen: (p: string) => void }) {
  const [open, setOpen] = useState(selRoot === root.id);
  useEffect(() => { if (selRoot === root.id) setOpen(true); }, [selRoot, root.id]);
  const selected = selRoot === root.id && selPath === "";
  return (
    <div>
      <div className={cx(ROW, "pl-2", selected && "bg-surface-2 font-semibold")}>
        <Toggle open={open} name={root.name} onClick={() => setOpen(!open)} />
        <button type="button" aria-current={selected ? "location" : undefined} className="flex items-center gap-2 flex-1 min-w-0 text-left h-full"
          onClick={() => { setOpen(true); onOpen(""); }}>
          <HardDrive size={15} className="text-muted shrink-0" aria-hidden /><span className="truncate">{root.name}</span>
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
  if (q.isLoading) return <div className="text-muted text-[12.5px] h-8 flex items-center" style={{ paddingLeft: depth * 16 + 12 }}>Loading…</div>;
  if (q.error) return null;
  const dirs = (q.data?.items ?? []).filter((x: any) => x.is_dir);
  return <>{dirs.map((d: any) => <FolderNode key={d.id} d={d} depth={depth} selRoot={selRoot} selPath={selPath} onOpen={onOpen} />)}</>;
}

function FolderNode({ d, depth, selRoot, selPath, onOpen }: { d: any; depth: number; selRoot: number | null; selPath: string; onOpen: (p: string) => void }) {
  const onSelPath = selRoot === d.root_id && (selPath === d.rel_path || selPath.startsWith(d.rel_path + "/"));
  const [open, setOpen] = useState(onSelPath);
  useEffect(() => { if (onSelPath) setOpen(true); }, [onSelPath]);
  const selected = selRoot === d.root_id && selPath === d.rel_path;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (selected) ref.current?.scrollIntoView({ block: "nearest" }); }, [selected]);
  return (
    <div>
      <div ref={ref} className={cx(ROW, selected && "bg-surface-2 font-semibold")} style={{ paddingLeft: depth * 16 + 8 }}>
        <Toggle open={open} name={d.name} onClick={() => setOpen(!open)} />
        <button type="button" aria-current={selected ? "location" : undefined} className="flex items-center gap-2 flex-1 min-w-0 text-left h-full"
          onClick={() => onOpen(d.rel_path)} title={d.rel_path}>
          {open ? <FolderOpen size={15} className="text-muted shrink-0" aria-hidden /> : <FileIcon f={d} size={15} />}
          <span className="truncate">{d.name}</span>
        </button>
      </div>
      {open && <FolderChildren rootId={d.root_id} path={d.rel_path} depth={depth + 1} selRoot={selRoot} selPath={selPath} onOpen={onOpen} />}
    </div>
  );
}
