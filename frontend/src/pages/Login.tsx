import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth, type Me } from "../hooks/useAuth";
import { api, errMsg } from "../services/api";
import { Button, Field, Input } from "../components/ui";

export function BrandBlock({ dark = false }: { dark?: boolean }) {
  return (
    <div>
      <div className={dark ? "text-white" : ""}>
        <div className="flex items-center gap-3">
          <span className={`h-10 w-10 flex items-center justify-center text-[15px] font-bold ${dark ? "bg-white text-black" : "bg-primary text-on-primary"}`}>DS</span>
          <div>
            <div className="text-[20px] font-semibold tracking-tight leading-none">Dialogue Studio</div>
            <div className="text-[11px] uppercase tracking-[.2em] opacity-70 mt-1">Studio OS</div>
          </div>
        </div>
        <div className="mt-6 text-[13px] opacity-80">Architecture. People. Projects.</div>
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
      <div className="hidden md:flex bg-[#1f1f1f] p-12 flex-col justify-between relative overflow-hidden">
        <BrandBlock dark />
        <svg className="absolute right-0 bottom-0 opacity-20" width="520" height="420" viewBox="0 0 520 420" aria-hidden>
          {Array.from({ length: 14 }).map((_, i) => <line key={i} x1={i * 40} y1="0" x2={i * 40} y2="420" stroke="#fff" strokeWidth=".5" />)}
          {Array.from({ length: 11 }).map((_, i) => <line key={`h${i}`} x1="0" y1={i * 40} x2="520" y2={i * 40} stroke="#fff" strokeWidth=".5" />)}
          <rect x="120" y="120" width="240" height="160" fill="none" stroke="#fff" strokeWidth="1.5" />
          <line x1="240" y1="120" x2="240" y2="280" stroke="#fff" strokeWidth="1.5" />
        </svg>
        <div className="text-white/50 text-[11px]">Local office system · Lalmatia, Dhaka</div>
      </div>
      <div className="flex items-center justify-center p-8">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4" aria-label="Sign in">
          <div className="md:hidden mb-6"><BrandBlock /></div>
          <div>
            <h1 className="text-[18px] font-semibold">Sign in</h1>
            <p className="text-muted text-[12px]">Use your individual Dialogue Studio OS account.</p>
          </div>
          <Field label="Username"><Input autoFocus autoComplete="username" value={username} onChange={(e) => setU(e.target.value)} required /></Field>
          <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setP(e.target.value)} required /></Field>
          {err && <div className="text-danger text-[12px] border border-danger px-2 py-1.5" role="alert">{err}</div>}
          <Button variant="primary" className="w-full justify-center h-9" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
          <p className="text-[11px] text-muted">Forgot your password? Ask an administrator to issue a temporary password.</p>
        </form>
      </div>
    </div>
  );
}
