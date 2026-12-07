import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth, type Me } from "../hooks/useAuth";
import { api, errMsg } from "../services/api";
import { Button, Field, Input } from "../components/ui";

export type Branding = { company_name: string; app_name: string; tagline: string; has_logo: boolean; primary?: string; edition?: boolean };

/** Two-letter mark from the configured company name ("Your Studio" -> "YS"); used when no logo is uploaded. */
export function brandInitials(name: string) {
  const words = (name || "").trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "S") + (words[1]?.[0] ?? words[0]?.[1] ?? "")).toUpperCase();
}

/** Public branding (company name, tagline, logo) set in Settings -> Company & branding. */
export function useBranding() {
  const [b, setB] = useState<Branding | null>(null);
  useEffect(() => {
    let live = true;
    api<Branding>("/branding").then((r) => { if (live) setB(r); }).catch(() => { /* fall back to neutral text */ });
    return () => { live = false; };
  }, []);
  return b;
}

export function BrandBlock({ dark = false, branding }: { dark?: boolean; branding: Branding | null }) {
  const company = branding?.company_name || "Studio OS";
  const app = branding?.app_name || "Studio OS";
  const [logoOk, setLogoOk] = useState(true);
  return (
    <div>
      <div className={dark ? "text-white" : ""}>
        <div className="flex items-center gap-3">
          {branding?.has_logo && logoOk ? (
            <span className={`h-11 w-11 shrink-0 rounded-sm flex items-center justify-center overflow-hidden ${dark ? "bg-white" : ""}`}>
              <img src="/api/branding/logo" alt="" className="max-h-10 max-w-10 object-contain" onError={() => setLogoOk(false)} />
            </span>
          ) : (
            <span className={`h-11 w-11 shrink-0 rounded-sm flex items-center justify-center text-[16px] font-bold ${dark ? "bg-white text-black" : "bg-primary text-on-primary"}`}>
              {brandInitials(company)}
            </span>
          )}
          <div className="min-w-0">
            <div className={`${company.length > 14 ? "text-[19px]" : "text-[24px]"} font-semibold tracking-tight leading-tight [overflow-wrap:anywhere]`}>{company}</div>
            {app !== company && <div className="text-[14px] tracking-wide opacity-70 mt-1.5">{app}</div>}
          </div>
        </div>
        {branding?.tagline && <div className="mt-8 text-[16px] opacity-80">{branding.tagline}</div>}
      </div>
    </div>
  );
}

export default function Login() {
  const { setMe } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as any;
  const [username, setU] = useState("");
  const [password, setP] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const branding = useBranding();
  const app = branding?.app_name || "Studio OS";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const me = await api<Me>("/auth/login", { method: "POST", body: { username, password } });
      setMe(me);
      nav(loc.state?.from && loc.state.from !== "/login" ? loc.state.from : "/", { replace: true });
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-h-full grid md:grid-cols-[1fr_440px]">
      <div className="hidden md:flex bg-[#1f1f1f] p-12 flex-col justify-between relative overflow-hidden" style={branding?.primary ? { backgroundColor: branding.primary } : undefined}>
        <BrandBlock dark branding={branding} />
        <svg className="absolute right-0 bottom-0 opacity-20" width="520" height="420" viewBox="0 0 520 420" aria-hidden>
          {Array.from({ length: 14 }).map((_, i) => <line key={i} x1={i * 40} y1="0" x2={i * 40} y2="420" stroke="#fff" strokeWidth=".5" />)}
          {Array.from({ length: 11 }).map((_, i) => <line key={`h${i}`} x1="0" y1={i * 40} x2="520" y2={i * 40} stroke="#fff" strokeWidth=".5" />)}
          <rect x="120" y="120" width="240" height="160" fill="none" stroke="#fff" strokeWidth="1.5" />
          <line x1="240" y1="120" x2="240" y2="280" stroke="#fff" strokeWidth="1.5" />
        </svg>
        <div className="text-white/60 text-[13px]">Local office system · runs on your office network</div>
      </div>
      <div className="flex items-center justify-center p-8">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5" aria-label="Sign in" noValidate={false}>
          <div className="md:hidden mb-6"><BrandBlock branding={branding} /></div>
          <div>
            <h1 className="t-page">Sign in</h1>
            <p className="text-muted text-[14px] mt-1">Use your individual {app} account.</p>
          </div>
          <Field label="Username"><Input autoFocus autoComplete="username" value={username} onChange={(e) => setU(e.target.value)} required /></Field>
          <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setP(e.target.value)} required /></Field>
          {err && <div className="text-danger bg-danger-bg text-[13.5px] border border-danger/50 rounded-sm px-3 py-2" role="alert">{err}</div>}
          <Button variant="primary" className="w-full h-10" loading={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
          <p className="text-[13px] text-muted">Forgot your password? Ask an administrator to issue a temporary password.</p>
        </form>
      </div>
    </div>
  );
}
