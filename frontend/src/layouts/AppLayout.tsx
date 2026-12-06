import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, ChevronsLeft, ChevronsRight, LogOut, Moon, Plus, Search, Sun, Keyboard } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { useLive, useLiveEvent } from "../hooks/useLive";
import { get, patch, post } from "../services/api";
import { Avatar, DemoBanner, Modal, cx, fmtDateTime, toast } from "../components/ui";
import { visibleNav } from "./nav";
import { applyBrand } from "../hooks/useAuth";

function Wordmark({ collapsed }: { collapsed: boolean }) {
  const { me } = useAuth();
  const [logoOk, setLogoOk] = useState(!!me?.settings.brand?.logo_path);
  return (
    <Link to="/" className="flex items-center gap-2 px-3 h-12 border-b border-line">
      {logoOk ? (
        <img src="/api/branding/logo" alt="" className="h-6 w-6 object-contain" onError={() => setLogoOk(false)} />
      ) : (
        <span className="h-6 w-6 bg-primary text-on-primary text-[11px] font-bold flex items-center justify-center shrink-0">DS</span>
      )}
      {!collapsed && (
        <span className="leading-tight">
          <span className="block font-semibold tracking-tight text-[13px]">{me?.settings.company_name ?? "Dialogue Studio"}</span>
          <span className="block text-[10px] text-muted uppercase tracking-[.12em]">Studio OS</span>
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
      <Search size={14} className="absolute left-2 top-2 text-muted" />
      <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder="Search projects, tasks, files, people…  ( / )"
        aria-label="Global search" className="w-full h-8 pl-7 pr-2 border border-line-strong bg-bg text-[13px]" />
      {open && q.length >= 2 && (
        <div className="absolute top-9 left-0 right-0 bg-bg border border-line-strong z-40 max-h-96 overflow-y-auto shadow-sm">
          {data.length === 0 && <div className="p-3 text-muted text-[12px]">No authorized results.</div>}
          {data.map((r: any) => (
            <button key={`${r.type}-${r.id}`} onMouseDown={() => { nav(r.link); setOpen(false); setQ(""); }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface border-b border-line last:border-0">
              <div className="flex gap-2 items-baseline"><span className="label-caps w-20 shrink-0">{r.type}</span>
                <span className="truncate">{r.title}</span></div>
              {r.sub && <div className="text-[11px] text-muted pl-[88px] truncate">{r.sub}</div>}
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
      <button aria-label={`Notifications (${unread} unread)`} onClick={() => setOpen((o) => !o)} className="relative p-1.5 hover:bg-surface">
        <Bell size={16} />
        {unread > 0 && <span className="absolute -top-0.5 -right-0.5 bg-danger text-white text-[9px] min-w-[15px] h-[15px] px-0.5 flex items-center justify-center num">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-9 w-96 bg-bg border border-line-strong z-40 shadow-sm">
          <div className="flex justify-between items-center px-3 h-9 border-b border-line">
            <span className="label-caps !text-ink">Notifications</span>
            <button className="text-[11px] underline" onClick={async () => { await post("/notifications/read"); qc.invalidateQueries({ queryKey: ["notifications"] }); }}>Mark all read</button>
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {(data?.items ?? []).length === 0 && <div className="p-4 text-muted text-[12px]">You're all caught up.</div>}
            {(data?.items ?? []).map((n: any) => (
              <button key={n.id} onClick={() => { setOpen(false); if (n.link) nav(n.link); post("/notifications/read", { ids: [n.id] }).then(() => qc.invalidateQueries({ queryKey: ["notifications"] })); }}
                className={cx("w-full text-left px-3 py-2 border-b border-line hover:bg-surface", !n.read_at && "bg-surface")}>
                <div className="flex justify-between gap-2"><span className={cx("text-[12.5px]", !n.read_at && "font-semibold")}>{n.title}</span>
                  <span className="text-[10.5px] text-muted whitespace-nowrap">{fmtDateTime(n.created_at)}</span></div>
                {n.body && <div className="text-[11.5px] text-muted truncate">{n.body}</div>}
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
      <button onClick={() => setOpen((o) => !o)} className="h-8 px-2.5 bg-primary text-on-primary flex items-center gap-1 text-[12.5px] font-medium" aria-haspopup="menu">
        <Plus size={14} /> New
      </button>
      {open && (
        <div className="absolute right-0 top-9 w-48 bg-bg border border-line-strong z-40 shadow-sm" role="menu" onMouseLeave={() => setOpen(false)}>
          {items.map((i) => (
            <button key={i.to} role="menuitem" onClick={() => { setOpen(false); nav(i.to); }} className="w-full text-left px-3 py-1.5 hover:bg-surface text-[12.5px]">{i.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

const SHORTCUTS: [string, string][] = [["/", "Focus global search"], ["g d", "Dashboard"], ["g t", "My tasks"], ["g p", "Projects"],
  ["g f", "File Explorer"], ["g m", "Messenger"], ["g c", "Calendar"], ["?", "Show shortcuts"]];

export default function AppLayout() {
  const { me, has, logout, setMe } = useAuth();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("dsos.sidebar") === "1");
  const [help, setHelp] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  const { connected } = useLive();
  const sections = visibleNav(has);
  const { data: unreadChat } = useQuery({ queryKey: ["chat-unread"], queryFn: () => get<any>("/chat/unread"), refetchInterval: 60_000 });
  const qc = useQueryClient();
  useLiveEvent("message", () => qc.invalidateQueries({ queryKey: ["chat-unread"] }));

  useEffect(() => localStorage.setItem("dsos.sidebar", collapsed ? "1" : "0"), [collapsed]);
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

  if (!me) return null;
  const name = me.employee?.preferred_name || me.employee?.full_name || me.user.username;
  return (
    <div className="h-full flex flex-col">
      {me.settings.demo_mode && <DemoBanner />}
      <div className="flex-1 flex min-h-0">
        <aside className={cx("border-r border-line bg-bg flex flex-col shrink-0", collapsed ? "w-[52px]" : "w-[228px]")} aria-label="Main navigation">
          <Wordmark collapsed={collapsed} />
          <nav className="flex-1 overflow-y-auto py-2">
            {sections.map((s) => (
              <div key={s.section} className="mb-3">
                {!collapsed && <div className="label-caps px-3 mb-1">{s.section}</div>}
                {s.items.map((i) => (
                  <NavLink key={i.to} to={i.to} end={i.to === "/"} title={i.label}
                    className={({ isActive }) => cx("flex items-center gap-2.5 h-8 px-3 text-[12.5px] border-l-2",
                      isActive ? "border-primary bg-surface font-semibold" : "border-transparent text-ink/80 hover:bg-surface")}>
                    <i.icon size={15} strokeWidth={1.75} className="shrink-0" />
                    {!collapsed && <span className="truncate flex-1">{i.label}</span>}
                    {!collapsed && i.to === "/messenger" && unreadChat?.unread > 0 && (
                      <span className="text-[10px] bg-primary text-on-primary px-1 num">{unreadChat.unread}</span>
                    )}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <button onClick={() => setCollapsed((c) => !c)} className="h-9 border-t border-line flex items-center justify-center text-muted hover:bg-surface" aria-label="Collapse sidebar">
            {collapsed ? <ChevronsRight size={15} /> : <><ChevronsLeft size={15} /><span className="ml-1 text-[11px]">Collapse</span></>}
          </button>
        </aside>
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-12 border-b border-line flex items-center gap-3 px-4 bg-bg">
            <GlobalSearch />
            <div className="flex-1" />
            <span className={cx("text-[10.5px] uppercase tracking-wide", connected ? "text-ok" : "text-muted")} title="Live connection">
              {connected ? "● Live" : "○ Offline"}
            </span>
            <QuickCreate />
            <Notifications />
            <button onClick={() => setHelp(true)} aria-label="Keyboard shortcuts" className="p-1.5 hover:bg-surface"><Keyboard size={16} /></button>
            <button onClick={toggleTheme} aria-label="Toggle dark mode" className="p-1.5 hover:bg-surface">
              {me.user.theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <Link to={me.employee ? `/employees/${me.employee.id}` : "/"} className="flex items-center gap-2 pl-2 border-l border-line">
              <Avatar name={name} />
              <span className="leading-tight hidden md:block">
                <span className="block text-[12px] font-medium">{name}</span>
                <span className="block text-[10.5px] text-muted">{me.user.role_name}</span>
              </span>
            </Link>
            <button aria-label="Sign out" title="Sign out" className="p-1.5 hover:bg-surface"
              onClick={async () => { await logout(); nav("/login"); toast.ok("Signed out"); }}><LogOut size={15} /></button>
          </header>
          <main className="flex-1 overflow-y-auto bg-bg" key={loc.pathname}>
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
