import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, setCsrf } from "../services/api";

export type Me = {
  user: { id: number; username: string; role: string; role_name: string; theme: string; must_change_password: boolean;
    notification_prefs: Record<string, boolean> };
  employee: { id: number; full_name: string; preferred_name: string; designation: string; department_id: number | null } | null;
  permissions: string[];
  csrf_token: string;
  settings: { company_name: string; app_name: string; tagline: string; brand: any; currency: string; timezone: string;
    demo_mode: boolean; demo_banner?: string; weekly_holidays: string[]; work_hours: any };
  version: string;
};

type Ctx = {
  me: Me | null;
  loading: boolean;
  needsSetup: boolean;
  has: (perm: string) => boolean;
  isAdminish: boolean;
  refresh: () => Promise<void>;
  setMe: (m: Me | null) => void;
  logout: () => Promise<void>;
};

const AuthCtx = createContext<Ctx>(null as any);

export function applyBrand(brand: any, theme: string) {
  document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
  if (theme !== "dark" && brand) {
    if (brand.primary) document.documentElement.style.setProperty("--ds-primary", brand.primary);
    if (brand.accent) document.documentElement.style.setProperty("--ds-accent", brand.accent);
  } else {
    document.documentElement.style.removeProperty("--ds-primary");
    document.documentElement.style.removeProperty("--ds-accent");
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMeState] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);

  const setMe = useCallback((m: Me | null) => {
    setMeState(m);
    if (m) {
      setCsrf(m.csrf_token);
      applyBrand(m.settings.brand, m.user.theme);
      document.title = m.settings.app_name || "Studio OS";
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const st = await api<{ needs_setup: boolean }>("/setup/status");
      setNeedsSetup(st.needs_setup);
      if (st.needs_setup) {
        setMeState(null);
        return;
      }
      setMe(await api<Me>("/auth/me"));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMeState(null);
    } finally {
      setLoading(false);
    }
  }, [setMe]);

  useEffect(() => {
    refresh();
    const onUnauth = () => setMeState(null);
    window.addEventListener("studioos:unauthorized", onUnauth);
    return () => window.removeEventListener("studioos:unauthorized", onUnauth);
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } finally {
      setMeState(null);
    }
  }, []);

  const has = useCallback((perm: string) => !!me?.permissions.includes(perm), [me]);
  const isAdminish = !!me && ["super_admin", "admin"].includes(me.user.role);

  return (
    <AuthCtx.Provider value={{ me, loading, needsSetup, has, isAdminish, refresh, setMe, logout }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
