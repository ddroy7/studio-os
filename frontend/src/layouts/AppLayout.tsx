import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, LogOut, Moon, Plus, Search, Sun, Keyboard } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { useLive, useLiveEvent } from "../hooks/useLive";
import { get, patch, post } from "../services/api";
import { Avatar, DemoBanner, IconButton, Modal, cx, fmtDateTime, toast } from "../components/ui";
import { visibleNav, type CounterKey, type NavItem } from "./nav";
import { applyBrand } from "../hooks/useAuth";
import { brandInitials } from "../pages/Login";

function Wordmark({ collapsed }: { collapsed: boolean }) {
  const { me } = useAuth();
  const [logoOk, setLogoOk] = useState(!!me?.settings.brand?.logo_path);
  return (
    <Link to="/" className="flex items-center gap-2.5 px-3.5 h-14 border-b border-line shrink-0" aria-label={`${me?.settings.app_name || "Studio OS"} — dashboard`}>
      {logoOk ? (
        <img src="/api/branding/logo" alt="" className="h-6 w-6 object-contain" onError={() => setLogoOk(false)} />
      ) : (
        <span className="h-7 w-7 bg-primary text-on-primary text-[12px] font-bold flex items-center justify-center shrink-0 rounded-sm">{brandInitials(me?.settings.company_name || "")}</span>
      )}
      {!collapsed && (
        <span className="leading-tight">
          <span className="block font-semibold tracking-tight text-[14.5px]">{me?.settings.company_name || "Studio OS"}</span>
          <span className="block text-[12px] text-muted">{me?.settings.app_name || "Studio OS"}</span>
        </span>
      )}
    </Link>
  );
}

function GlobalSearch() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const nav = useNavigate();
  const { data = [] } = useQuery({ queryKey: ["search", q], queryFn: () => get<any[]>(`/search?q=${encodeURIComponent(q)}`), enabled: q.length >= 2 });
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target as HTMLElement).closest("input,textarea,select")) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  return (
    <div className="relative w-full max-w-md">
      <Search size={15} className="absolute left-2.5 top-[11px] text-muted" aria-hidden />
      <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder="Search projects, tasks, files, people…   /"
        aria-label="Global search" className="w-full h-9 pl-8 pr-2 border border-line-strong rounded-sm bg-bg text-[14px] placeholder:text-muted" />
      {open && q.length >= 2 && (
        <div className="absolute top-10 left-0 right-0 bg-bg border border-line-strong rounded-sm z-40 max-h-96 overflow-y-auto shadow-md">
          {data.length === 0 && <div className="p-3 text-muted text-[13px]">No results you have access to.</div>}
          {data.map((r: any) => (
            <button key={`${r.type}-${r.id}`} onMouseDown={() => { nav(r.link); setOpen(false); setQ(""); }}
              className="w-full text-left px-3 py-2 hover:bg-surface focus-visible:bg-surface border-b border-line last:border-0">
              <div className="flex gap-2 items-baseline"><span className="text-[12px] text-muted w-20 shrink-0 capitalize">{r.type}</span>
                <span className="truncate">{r.title}</span></div>
              {r.sub && <div className="text-[12px] text-muted pl-[88px] truncate">{r.sub}</div>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data } = useQuery({ queryKey: ["notifications"], queryFn: () => get<any>("/notifications"), refetchInterval: 60_000 });
  useLiveEvent("notification", (m) => {
    qc.invalidateQueries({ queryKey: ["notifications"] });
    if ("Notification" in window && Notification.permission === "granted" && document.hidden) new Notification(m.title);
  });
  const unread = data?.unread ?? 0;
  return (
    <div className="relative">
      <IconButton label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-expanded={open} onClick={() => setOpen((o) => !o)} className="relative">
        <Bell size={17} />
        {unread > 0 && <span aria-hidden className="absolute top-0.5 right-0.5 bg-danger text-white text-[10px] font-semibold min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center num">{unread > 99 ? "99+" : unread}</span>}
      </IconButton>
      {open && (
        <div className="absolute right-0 top-11 w-96 bg-bg border border-line-strong rounded-sm z-40 shadow-md" role="dialog" aria-label="Notifications">
          <div className="flex justify-between items-center px-4 h-11 border-b border-line">
            <span className="font-semibold">Notifications</span>
            <button className="text-[12.5px] underline" onClick={async () => { await post("/notifications/read"); qc.invalidateQueries({ queryKey: ["notifications"] }); }}>Mark all read</button>
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {(data?.items ?? []).length === 0 && <div className="p-4 text-muted text-[13px]">You're all caught up.</div>}
            {(data?.items ?? []).map((n: any) => (
              <button key={n.id} onClick={() => { setOpen(false); if (n.link) nav(n.link); post("/notifications/read", { ids: [n.id] }).then(() => qc.invalidateQueries({ queryKey: ["notifications"] })); }}
                className={cx("w-full text-left px-4 py-2.5 border-b border-line hover:bg-surface", !n.read_at && "bg-surface")}>
                <div className="flex justify-between gap-2"><span className={cx("text-[13.5px]", !n.read_at && "font-semibold")}>{!n.read_at && <span className="sr-only">Unread: </span>}{n.title}</span>
                  <span className="text-[12px] text-muted whitespace-nowrap">{fmtDateTime(n.created_at)}</span></div>
                {n.body && <div className="text-[12.5px] text-muted truncate">{n.body}</div>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function QuickCreate() {
  const [open, setOpen] = useState(false);
  const { has, me } = useAuth();
  const nav = useNavigate();
  const items = [
    has("projects.create") && { label: "New project", to: "/projects?new=1", key: "p" },
    { label: "New task", to: "/my-tasks?new=1", key: "t" },
    { label: "Send files", to: "/transfers?compose=1", key: "f" },
    { label: "Log time", to: "/timesheets?new=1", key: "h" },
    { label: "Request leave", to: "/leave?new=1", key: "l" },
    { label: "New meeting", to: "/calendar?new=1", key: "m" },
    has("employees.manage") && { label: "New employee", to: "/employees?new=1", key: "e" },
  ].filter(Boolean) as { label: string; to: string }[];
  void me;
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="h-9 px-3 bg-primary text-on-primary rounded-sm flex items-center gap-1.5 text-[14px] font-medium" aria-haspopup="menu" aria-expanded={open}>
        <Plus size={15} aria-hidden /> New
      </button>
      {open && (
        <div className="absolute right-0 top-11 w-52 bg-bg border border-line-strong rounded-sm z-40 shadow-md py-1" role="menu" onMouseLeave={() => setOpen(false)} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
          {items.map((i) => (
            <button key={i.to} role="menuitem" onClick={() => { setOpen(false); nav(i.to); }} className="w-full text-left px-3 h-9 hover:bg-surface focus-visible:bg-surface text-[14px]">{i.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

const SHORTCUTS: [string, string][] = [["/", "Focus global search"], ["g d", "Dashboard"], ["g t", "My tasks"], ["g p", "Projects"],
  ["g f", "File Explorer"], ["g m", "Messenger"], ["g c", "Calendar"], ["?", "Show shortcuts"]];

function readJSON<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? "") as T; } catch { return fallback; }
}

type Tip = { text: string; top: number; left: number } | null;
function NavEntry({ item, collapsed, count, onTip }: { item: NavItem; collapsed: boolean; count?: number; onTip: (t: Tip) => void }) {
  const label = count ? `${item.label}, ${count} ${item.counterLabel ?? ""}`.trim() : item.label;
  const show = (e: { currentTarget: HTMLElement }) => {
    if (!collapsed) return;
    const r = e.currentTarget.getBoundingClientRect();
    onTip({ text: label, top: r.top + r.height / 2, left: r.right + 8 });
  };
  return (
    <NavLink to={item.to} end={item.to === "/"} aria-label={collapsed ? label : undefined}
      onMouseEnter={show} onFocus={show} onMouseLeave={() => onTip(null)} onBlur={() => onTip(null)}
      className={({ isActive }) => cx("flex items-center gap-3 h-9 text-[14px] border-l-[3px] rounded-r-sm",
        collapsed ? "px-[15px] justify-center" : "px-3",
        isActive ? "border-primary bg-surface-2 font-semibold text-ink" : "border-transparent text-ink/80 hover:bg-surface hover:text-ink")}>
      <span className="relative shrink-0">
        <item.icon size={17} strokeWidth={1.75} aria-hidden />
        {collapsed && !!count && <span aria-hidden className="absolute -top-1.5 -right-2 h-2 w-2 rounded-full bg-primary border border-bg" />}
      </span>
      {!collapsed && <span className="truncate flex-1">{item.label}</span>}
      {!collapsed && !!count && (
        <span className="text-[12px] font-semibold min-w-[22px] h-5 px-1.5 rounded-full bg-primary text-on-primary num inline-flex items-center justify-center"
          aria-label={`${count} ${item.counterLabel ?? ""}`} title={`${count} ${item.counterLabel ?? ""}`}>{count > 99 ? "99+" : count}</span>
      )}
    </NavLink>
  );
}

export default function AppLayout() {
  const { me, has, logout, setMe } = useAuth();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("studioos.sidebar") === "1");
  const [closedSections, setClosedSections] = useState<string[]>(() => readJSON("studioos.sidebar.sections", []));
  const [help, setHelp] = useState(false);
  const [tip, setTip] = useState<Tip>(null);
  const nav = useNavigate();
  const loc = useLocation();
  const { connected } = useLive();
  const sections = visibleNav(has);
  const { data: counts } = useQuery({ queryKey: ["nav-counts"], queryFn: () => get<Record<CounterKey, number>>("/nav/counts"), refetchInterval: 60_000 });
  const qc = useQueryClient();
  const refreshCounts = () => { qc.invalidateQueries({ queryKey: ["nav-counts"] }); qc.invalidateQueries({ queryKey: ["chat-unread"] }); };
  useLiveEvent("message", refreshCounts);
  useLiveEvent("read", refreshCounts);
  useLiveEvent("notification", refreshCounts);
  useEffect(() => { refreshCounts(); }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => localStorage.setItem("studioos.sidebar", collapsed ? "1" : "0"), [collapsed]);
  useEffect(() => localStorage.setItem("studioos.sidebar.sections", JSON.stringify(closedSections)), [closedSections]);
  useEffect(() => {
    let g = false;
    let t: any;
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea,select,[contenteditable]")) return;
      if (e.key === "?") return setHelp(true);
      if (e.key === "g") { g = true; clearTimeout(t); t = setTimeout(() => (g = false), 900); return; }
      if (g) {
        const map: Record<string, string> = { d: "/", t: "/my-tasks", p: "/projects", f: "/files", m: "/messenger", c: "/calendar" };
        if (map[e.key]) nav(map[e.key]);
        g = false;
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [nav]);

  const toggleTheme = async () => {
    if (!me) return;
    const theme = me.user.theme === "dark" ? "light" : "dark";
    await patch("/auth/preferences", { theme });
    setMe({ ...me, user: { ...me.user, theme } });
    applyBrand(me.settings.brand, theme);
  };
  const toggleSection = (name: string) =>
    setClosedSections((c) => (c.includes(name) ? c.filter((x) => x !== name) : [...c, name]));

  if (!me) return null;
  const name = me.employee?.preferred_name || me.employee?.full_name || me.user.username;
  return (
    <div className="h-full flex flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[80] focus:top-2 focus:left-2 focus:bg-bg focus:border focus:px-3 focus:py-2">Skip to content</a>
      {me.settings.demo_mode && <DemoBanner text={me.settings.demo_banner} />}
      <div className="flex-1 flex min-h-0">
        <aside className={cx("border-r border-line bg-bg flex flex-col shrink-0", collapsed ? "w-[60px]" : "w-[244px]")} aria-label="Main navigation">
          <Wordmark collapsed={collapsed} />
          <nav className="flex-1 py-3 overflow-y-auto" onScroll={() => setTip(null)}>
            {sections.map((s) => {
              const closed = !collapsed && closedSections.includes(s.section);
              const hidden = s.items.reduce((a, i) => a + (i.counter ? counts?.[i.counter] ?? 0 : 0), 0);
              const id = `nav-${s.section.toLowerCase()}`;
              return (
                <div key={s.section} className={cx(collapsed ? "mb-2 pb-2 border-b border-line last:border-0" : "mb-3")}>
                  {!collapsed && (
                    <button type="button" onClick={() => toggleSection(s.section)} aria-expanded={!closed} aria-controls={id}
                      className="w-full flex items-center gap-1 px-3 h-7 label-caps hover:text-ink">
                      {closed ? <ChevronRight size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
                      <span className="flex-1 text-left">{s.section}</span>
                      {closed && hidden > 0 && <span className="text-[11px] num normal-case tracking-normal bg-primary text-on-primary rounded-full px-1.5">{hidden}</span>}
                    </button>
                  )}
                  {!closed && (
                    <div id={id} className="space-y-px">
                      {s.items.map((i) => <NavEntry key={i.to} item={i} collapsed={collapsed} count={i.counter ? counts?.[i.counter] : undefined} onTip={setTip} />)}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
          {tip && (
            <div role="tooltip" className="fixed z-[70] pointer-events-none bg-primary text-on-primary text-[12.5px] font-medium px-2 py-1 rounded-sm whitespace-nowrap -translate-y-1/2"
              style={{ top: tip.top, left: tip.left }}>{tip.text}</div>
          )}
          <button onClick={() => { setCollapsed((c) => !c); setTip(null); }} aria-expanded={!collapsed}
            data-tip={collapsed ? "Expand sidebar" : undefined} data-tip-pos="right"
            className="h-11 border-t border-line flex items-center justify-center gap-1.5 text-muted hover:bg-surface hover:text-ink text-[13px]"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <ChevronsRight size={16} /> : <><ChevronsLeft size={16} /><span>Collapse</span></>}
          </button>
        </aside>
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-14 border-b border-line flex items-center gap-2 px-5 bg-bg shrink-0">
            <GlobalSearch />
            <div className="flex-1" />
            <span className={cx("text-[12.5px] inline-flex items-center gap-1.5 mr-1", connected ? "text-ok" : "text-muted")}
              title={connected ? "Live updates connected" : "Live updates disconnected — data refreshes when you reload"}>
              <span aria-hidden className={cx("h-2 w-2 rounded-full", connected ? "bg-ok" : "bg-line-strong")} />
              {connected ? "Live" : "Offline"}
            </span>
            <QuickCreate />
            <Notifications />
            <IconButton label="Keyboard shortcuts" onClick={() => setHelp(true)}><Keyboard size={17} /></IconButton>
            <IconButton label={me.user.theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleTheme}>
              {me.user.theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </IconButton>
            <Link to={me.employee ? `/employees/${me.employee.id}` : "/account"} className="flex items-center gap-2.5 pl-3 ml-1 border-l border-line h-9">
              <Avatar name={name} size={30} />
              <span className="leading-tight hidden lg:block">
                <span className="block text-[13.5px] font-medium">{name}</span>
                <span className="block text-[12px] text-muted">{me.user.role_name}</span>
              </span>
            </Link>
            <IconButton label="Sign out" tipPos="left"
              onClick={async () => { await logout(); nav("/login"); toast.ok("Signed out"); }}><LogOut size={16} /></IconButton>
          </header>
          <main id="main" tabIndex={-1} className="flex-1 overflow-y-auto bg-bg focus:outline-none" key={loc.pathname}>
            <Outlet />
          </main>
        </div>
      </div>
      <Modal open={help} onClose={() => setHelp(false)} title="Keyboard shortcuts">
        <table className="ds"><tbody>{SHORTCUTS.map(([k, v]) => <tr key={k}><td className="font-mono w-20">{k}</td><td>{v}</td></tr>)}</tbody></table>
      </Modal>
    </div>
  );
}
