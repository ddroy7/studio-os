/**
 * Studio OS UI kit — monochrome, thin borders, minimal rounding, no gradients.
 * Every page builds from these primitives so typography, spacing, density and status
 * colours stay consistent. Tokens live in src/styles/index.css.
 *
 * Type scale: page title 25px · section 16px · stat 30px · body/inputs 14px · table 13.5px · secondary 12.5px.
 * Spacing: Tailwind units 1/2/3/4/6/8 = 4/8/12/16/24/32px. Controls are 36px high (32px for "sm" inline actions).
 * Status colour is functional only (red = blocked/overdue/failed, amber = waiting/review, green = approved/done,
 * gray = inactive) and is always paired with text and an icon.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes,
  type SelectHTMLAttributes, type TextareaHTMLAttributes, type KeyboardEvent as RKeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowDown, ArrowUp, Check, CheckCircle2, ChevronDown, ChevronRight, ChevronsUpDown, Circle,
  CircleDot, Clock, Loader2, OctagonAlert, X, XCircle } from "lucide-react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------------------------------------------------------------- formatting
export const fmtDate = (v?: string | null) => {
  if (!v) return "—";
  const d = new Date(v.length <= 10 ? v + "T00:00:00" : v);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};
export const fmtDateTime = (v?: string | null) => {
  if (!v) return "—";
  return new Date(v).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
    timeZone: "Asia/Dhaka" });
};
export const fmtTime = (v?: string | null) =>
  v ? new Date(v).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }) : "—";
export const fmtSize = (n?: number) => {
  if (!n) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let x = n;
  while (x >= 1024 && i < u.length - 1) { x /= 1024; i++; }
  return `${x.toFixed(i ? 1 : 0)} ${u[i]}`;
};
export const fmtMoney = (n?: number | null, cur = "BDT") =>
  n == null ? "—" : `${cur} ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const titleCase = (s?: string) => (s ?? "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
/** "revision_required" → "Revision required" (sentence case for labels and badges). */
export const sentence = (s?: string) => { const t = (s ?? "").replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
export const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });

// ---------------------------------------------------------------- buttons & inputs
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "default" | "ghost" | "danger"; size?: "sm" | "md"; icon?: ReactNode;
  /** Shows a spinner and blocks further clicks (prevents double submission). */
  loading?: boolean;
};
export function Button({ variant = "default", size = "md", icon, loading, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 border rounded-sm font-medium whitespace-nowrap select-none",
        "disabled:opacity-45 disabled:cursor-not-allowed transition-colors",
        size === "sm" ? "h-8 px-2.5 text-[13px]" : "h-9 px-3.5 text-[14px]",
        variant === "primary" && "bg-primary text-on-primary border-primary hover:opacity-90",
        variant === "default" && "bg-bg border-line-strong hover:bg-surface",
        variant === "ghost" && "border-transparent hover:bg-surface",
        variant === "danger" && "bg-bg border-danger text-danger hover:bg-danger-bg",
        className,
      )}
    >
      {loading ? <Loader2 size={size === "sm" ? 13 : 15} className="animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

/** Icon-only button with an accessible name and a visible tooltip. */
export function IconButton({ label, children, tipPos, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string; tipPos?: "bottom" | "left" | "right";
}) {
  return (
    <button {...rest} aria-label={label} data-tip={label} data-tip-pos={tipPos ?? "bottom"}
      className={cx("inline-flex items-center justify-center h-9 w-9 rounded-sm hover:bg-surface text-ink/80 hover:text-ink", className)}>
      {children}
    </button>
  );
}

const inputCls = "w-full h-9 px-2.5 border border-line-strong rounded-sm bg-bg text-[14px] placeholder:text-muted " +
  "aria-[invalid=true]:border-danger disabled:bg-surface disabled:text-muted";
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cx("w-full px-2.5 py-2 border border-line-strong rounded-sm bg-bg text-[14px] min-h-[76px] placeholder:text-muted aria-[invalid=true]:border-danger", p.className)} />
);
export function Select({ options, placeholder, ...p }: SelectHTMLAttributes<HTMLSelectElement> & {
  options: (string | { value: string | number; label: string })[]; placeholder?: string;
}) {
  return (
    <select {...p} className={cx(inputCls, "pr-7", p.className)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => typeof o === "string"
        ? <option key={o} value={o}>{sentence(o)}</option>
        : <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/**
 * Form field. The label element wraps the control, so the label is always associated.
 * `required` adds a visible "Required" marker; `optional` adds "(optional)"; `error` renders an inline message.
 */
export function Field({ label, children, hint, className, required, optional, error }: {
  label: string; children: ReactNode; hint?: ReactNode; className?: string; required?: boolean; optional?: boolean; error?: string | null;
}) {
  return (
    <label className={cx("block", className)}>
      <span className="flex items-baseline gap-1.5 mb-1 text-[13px] font-medium text-ink">
        {label}
        {required && <span className="text-danger" aria-hidden>*</span>}
        {required && <span className="sr-only">(required)</span>}
        {optional && <span className="text-muted font-normal text-[12px]">(optional)</span>}
      </span>
      {children}
      {error ? <span role="alert" className="flex items-center gap-1 text-[12.5px] text-danger mt-1"><OctagonAlert size={13} aria-hidden />{error}</span>
        : hint ? <span className="block text-[12.5px] text-muted mt-1">{hint}</span> : null}
    </label>
  );
}
export function Checkbox({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cx("inline-flex items-center gap-2 select-none min-h-[28px]", disabled ? "opacity-50" : "cursor-pointer")}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--ds-text)] h-4 w-4" />
      <span>{label}</span>
    </label>
  );
}

export type Option = { value: string | number; label: string; sub?: string };
/**
 * Searchable dropdown (combobox). Keyboard: type to filter, ↑/↓ to move, Enter to choose, Esc to close.
 * Use instead of <Select> when there are more than ~10 options (people, projects, files).
 */
export function SearchSelect({ options, value, onChange, placeholder = "Select…", ariaLabel, disabled, clearable = true, invalid }: {
  options: Option[]; value: string | number | "" | null | undefined; onChange: (v: string) => void;
  placeholder?: string; ariaLabel?: string; disabled?: boolean; clearable?: boolean; invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const current = options.find((o) => String(o.value) === String(value ?? ""));
  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return ql ? options.filter((o) => (o.label + " " + (o.sub ?? "")).toLowerCase().includes(ql)) : options;
  }, [options, q]);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  const choose = (o?: Option) => { if (o) { onChange(String(o.value)); setOpen(false); setQ(""); } };
  const key = (e: RKeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, shown.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Enter") { if (open) { e.preventDefault(); choose(shown[hi]); } }
    else if (e.key === "Escape") { setOpen(false); }
  };
  return (
    <div ref={box} className="relative">
      <div className={cx(inputCls, "flex items-center gap-1 pr-1", invalid && "!border-danger", disabled && "bg-surface")}>
        <input role="combobox" aria-expanded={open} aria-controls={id} aria-label={ariaLabel} aria-autocomplete="list"
          aria-invalid={invalid || undefined} disabled={disabled}
          className="flex-1 min-w-0 bg-transparent outline-none placeholder:text-muted"
          placeholder={current ? current.label : placeholder}
          value={open ? q : current?.label ?? ""}
          onFocus={() => { setOpen(true); setHi(0); }}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }}
          onKeyDown={key} />
        {clearable && current && !disabled && (
          <button type="button" aria-label="Clear selection" className="p-1 text-muted hover:text-ink" onClick={() => onChange("")}><X size={13} /></button>
        )}
        <ChevronDown size={14} className="text-muted shrink-0" aria-hidden />
      </div>
      {open && !disabled && (
        <ul id={id} role="listbox" className="absolute z-50 mt-1 left-0 right-0 max-h-64 overflow-y-auto bg-bg border border-line-strong shadow-sm rounded-sm">
          {shown.length === 0 && <li className="px-3 py-2 text-muted text-[13px]">No matches</li>}
          {shown.map((o, i) => (
            <li key={o.value} role="option" aria-selected={String(o.value) === String(value ?? "")}
              onMouseDown={(e) => { e.preventDefault(); choose(o); }} onMouseEnter={() => setHi(i)}
              className={cx("px-3 py-1.5 cursor-pointer flex items-center gap-2", i === hi && "bg-surface")}>
              <span className="w-3.5 shrink-0">{String(o.value) === String(value ?? "") && <Check size={13} aria-hidden />}</span>
              <span className="min-w-0">
                <span className="block truncate">{o.label}</span>
                {o.sub && <span className="block text-[12px] text-muted truncate">{o.sub}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Wraps an async action so it cannot be triggered twice while running. */
export function useSubmit<A extends any[]>(fn: (...a: A) => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = async (...a: A) => {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { return await fn(...a); } finally { lock.current = false; setBusy(false); }
  };
  return [run, busy] as const;
}

// ---------------------------------------------------------------- layout
export function PageHeader({ title, subtitle, actions, crumbs }: {
  title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; crumbs?: { label: string; to?: string }[];
}) {
  return (
    <div className="border-b border-line px-6 pt-5 pb-4 bg-bg">
      {crumbs && (
        <nav className="text-[12.5px] text-muted mb-1.5" aria-label="Breadcrumb">
          <ol className="flex gap-1 flex-wrap items-center">
            {crumbs.map((c, i) => (
              <li key={i} className="flex gap-1 items-center">
                {c.to ? <Link to={c.to} className="hover:text-ink hover:underline">{c.label}</Link> : <span aria-current="page">{c.label}</span>}
                {i < crumbs.length - 1 && <ChevronRight size={12} aria-hidden />}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <h1 className="t-page">{title}</h1>
          {subtitle && <div className="text-muted text-[13px] mt-1">{subtitle}</div>}
        </div>
        {actions && <div className="flex gap-2 flex-wrap items-center">{actions}</div>}
      </div>
    </div>
  );
}
export const Page = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cx("p-6 space-y-6 max-w-[1680px]", className)}>{children}</div>
);
export function Panel({ title, subtitle, actions, children, className, pad = true }: {
  title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean;
}) {
  return (
    <section className={cx("border border-line bg-bg rounded-sm", className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 px-4 min-h-[48px] py-2 border-b border-line">
          <div className="min-w-0">
            <h2 className="t-section">{title}</h2>
            {subtitle && <div className="text-[12.5px] text-muted">{subtitle}</div>}
          </div>
          {actions && <div className="flex gap-1.5 items-center shrink-0">{actions}</div>}
        </header>
      )}
      <div className={pad ? "p-4" : ""}>{children}</div>
    </section>
  );
}

/**
 * Dashboard number. When `to` is set the whole card is a link to the filtered records it counts.
 */
export function Stat({ label, value, to, tone, hint, icon }: {
  label: string; value: ReactNode; to?: string; tone?: "danger" | "warn" | "ok"; hint?: ReactNode; icon?: ReactNode;
}) {
  const inner = (
    <div className={cx("border border-line rounded-sm px-4 py-3 bg-bg h-full flex flex-col gap-1", to && "group-hover:bg-surface group-hover:border-line-strong")}>
      <div className="flex items-center gap-1.5 text-[13px] text-muted">
        {icon && <span aria-hidden className="shrink-0">{icon}</span>}
        <span className="truncate">{label}</span>
        {to && <ChevronRight size={14} className="ml-auto opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />}
      </div>
      <div className={cx("text-[30px] font-semibold num leading-none tracking-tight", tone === "danger" && "text-danger",
        tone === "warn" && "text-warn", tone === "ok" && "text-ok")}>{value}</div>
      {hint && <div className="text-[12.5px] text-muted truncate">{hint}</div>}
    </div>
  );
  return to ? <Link to={to} className="group block h-full" aria-label={`${label}: ${typeof value === "string" || typeof value === "number" ? value : ""} — open list`}>{inner}</Link> : inner;
}
export const Empty = ({ children = "Nothing here yet.", icon, action }: { children?: ReactNode; icon?: ReactNode; action?: ReactNode }) => (
  <div className="text-muted text-[13px] py-8 px-4 text-center border border-dashed border-line rounded-sm flex flex-col items-center gap-2">
    {icon && <span aria-hidden className="text-muted">{icon}</span>}
    <div>{children}</div>
    {action}
  </div>
);
export const Spinner = ({ label = "Loading…" }: { label?: string }) => (
  <div role="status" className="text-muted text-[13px] py-4 flex items-center gap-2"><Loader2 size={14} className="animate-spin" aria-hidden />{label}</div>
);
export function ErrorBox({ error }: { error: any }) {
  if (!error) return null;
  return (
    <div role="alert" className="border border-danger bg-danger-bg text-danger px-3 py-2 text-[13px] rounded-sm flex gap-2 items-start">
      <OctagonAlert size={15} className="mt-0.5 shrink-0" aria-hidden />{String(error?.message ?? error)}
    </div>
  );
}

// ---------------------------------------------------------------- status
export type Tone = "muted" | "info" | "warn" | "danger" | "ok" | "solid";
export const STATUS_TONE: Record<string, Tone> = {
  todo: "muted", in_progress: "info", blocked: "danger", submitted: "warn", revision_required: "danger", approved: "ok",
  completed: "ok", cancelled: "muted", active: "info", inquiry: "muted", proposal: "warn", on_hold: "warn",
  archived: "muted", pending: "warn", rejected: "danger", sent: "info", draft: "muted", issued: "ok", wip: "muted",
  shared: "info", under_review: "warn", superseded: "muted", missing: "danger", online: "ok", disconnected: "danger",
  scanning: "info", suggested: "warn", excluded: "muted", open: "warn", resolved: "ok", answered: "ok", closed: "muted",
  pending_approval: "warn", verified: "ok", failed: "danger", potential: "muted", previous: "muted", inactive: "muted",
  overdue: "danger", acknowledged: "ok", delivered: "ok", ok: "ok", error: "danger",
};
/** Human labels that differ from the raw value. */
const STATUS_LABEL: Record<string, string> = { todo: "To do", wip: "WIP", in_progress: "In progress", submitted: "Submitted for review" };
const TONE_ICON: Record<Tone, any> = { muted: Circle, info: CircleDot, warn: Clock, danger: AlertTriangle, ok: CheckCircle2, solid: Circle };
const TONE_ICON_BY_STATUS: Record<string, any> = { rejected: XCircle, failed: XCircle, blocked: OctagonAlert, missing: XCircle, disconnected: XCircle };

export function Badge({ children, tone, icon }: { children: ReactNode; tone?: string; icon?: ReactNode | false }) {
  const t = (tone ?? "muted") as Tone;
  const I = TONE_ICON[t] ?? Circle;
  return (
    <span className={cx("inline-flex items-center gap-1 h-[22px] px-1.5 text-[12px] font-medium border rounded-sm whitespace-nowrap leading-none",
      t === "muted" && "text-muted border-line-strong bg-surface",
      t === "info" && "text-info border-info/40 bg-info-bg",
      t === "warn" && "text-warn border-warn/40 bg-warn-bg",
      t === "danger" && "text-danger border-danger/40 bg-danger-bg",
      t === "ok" && "text-ok border-ok/40 bg-ok-bg",
      t === "solid" && "bg-primary text-on-primary border-primary")}>
      {icon === false ? null : icon ?? <I size={12} aria-hidden strokeWidth={2.25} />}
      {children}
    </span>
  );
}
export const Status = ({ value }: { value?: string }) => {
  if (!value) return null;
  const I = TONE_ICON_BY_STATUS[value];
  return <Badge tone={STATUS_TONE[value]} icon={I ? <I size={12} aria-hidden strokeWidth={2.25} /> : undefined}>{STATUS_LABEL[value] ?? sentence(value)}</Badge>;
};
export const Priority = ({ value }: { value?: string }) =>
  value && value !== "normal"
    ? <Badge tone={value === "urgent" ? "danger" : value === "high" ? "warn" : "muted"}
        icon={value === "urgent" ? <AlertTriangle size={12} aria-hidden /> : value === "high" ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />}>
        {sentence(value)} priority
      </Badge>
    : null;

/**
 * Progress bar. `tone="auto"` turns red when `overdue` is set and green at 100%.
 * Always shows the number when `showValue` is set (never colour alone).
 */
export function Progress({ value, className, showValue, overdue, tone, label }: {
  value: number; className?: string; showValue?: boolean; overdue?: boolean; tone?: "auto" | "neutral"; label?: string;
}) {
  const v = Math.max(0, Math.min(100, Math.round(value || 0)));
  const fill = tone === "auto" ? (overdue ? "bg-danger" : v >= 100 ? "bg-ok" : "bg-primary") : "bg-primary";
  return (
    <div className={cx("flex items-center gap-2 w-full", className)}>
      <div className="h-2 bg-surface-2 rounded-full w-full overflow-hidden" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}
        aria-label={label ?? "Progress"}>
        <div className={cx("h-full rounded-full", fill)} style={{ width: `${v}%` }} />
      </div>
      {showValue && <span className="text-[12.5px] num text-muted w-9 text-right shrink-0">{v}%</span>}
    </div>
  );
}

// ---------------------------------------------------------------- tabs / segmented / modal / toast
export function Tabs<T extends string>({ tabs, value, onChange, size = "md" }: {
  tabs: { key: T; label: string; count?: number; icon?: ReactNode }[]; value: T; onChange: (k: T) => void; size?: "sm" | "md";
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: RKeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + tabs.length) % tabs.length;
    onChange(tabs[n].key);
    refs.current[n]?.focus();
  };
  return (
    <div className="flex gap-0 border-b border-line overflow-x-auto" role="tablist">
      {tabs.map((t, i) => (
        <button key={t.key} ref={(el) => { refs.current[i] = el; }} role="tab" aria-selected={value === t.key}
          tabIndex={value === t.key ? 0 : -1} onKeyDown={(e) => onKey(e, i)} onClick={() => onChange(t.key)}
          className={cx("px-3.5 border-b-2 -mb-px whitespace-nowrap inline-flex items-center gap-1.5",
            size === "sm" ? "h-9 text-[13px]" : "h-10 text-[14px]",
            value === t.key ? "border-primary font-semibold text-ink" : "border-transparent text-muted hover:text-ink")}>
          {t.icon}{t.label}
          {t.count != null && <span className={cx("text-[12px] num px-1.5 rounded-full", value === t.key ? "bg-primary text-on-primary" : "bg-surface-2 text-muted")}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Compact toggle group for view switches (Table / Grid, Day / Week / Month). */
export function Segmented<T extends string>({ options, value, onChange, ariaLabel }: {
  options: { key: T; label: string; icon?: ReactNode }[]; value: T; onChange: (k: T) => void; ariaLabel: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex border border-line-strong rounded-sm overflow-hidden h-9">
      {options.map((o, i) => (
        <button key={o.key} type="button" role="radio" aria-checked={value === o.key} onClick={() => onChange(o.key)}
          className={cx("px-3 text-[13px] inline-flex items-center gap-1.5", i > 0 && "border-l border-line-strong",
            value === o.key ? "bg-primary text-on-primary" : "bg-bg hover:bg-surface")}>
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  );
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
export function Modal({ open, onClose, title, children, footer, wide }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const body = ref.current?.querySelector<HTMLElement>(".ds-modal-body");
    const first = body?.querySelector<HTMLElement>(FOCUSABLE) ?? ref.current?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
      if (e.key !== "Tab" || !ref.current) return;
      const els = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!els.length) return;
      const a = els[0], z = els[els.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); prev?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-[7vh] px-4" onMouseDown={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} onMouseDown={(e) => e.stopPropagation()}
        className={cx("bg-bg border border-line-strong rounded-sm w-full max-h-[86vh] flex flex-col shadow-lg", wide ? "max-w-3xl" : "max-w-lg")}>
        <header className="flex items-center justify-between px-5 h-14 border-b border-line shrink-0">
          <h2 id={titleId} className="t-section">{title}</h2>
          <IconButton label="Close" onClick={onClose} tipPos="left"><X size={17} /></IconButton>
        </header>
        <div className="ds-modal-body p-5 overflow-y-auto space-y-4">{children}</div>
        {footer && <footer className="px-5 py-3 border-t border-line flex justify-end gap-2 shrink-0">{footer}</footer>}
      </div>
    </div>
  );
}

type ToastItem = { id: number; text: string; tone: "ok" | "error" };
let pushToast: (t: Omit<ToastItem, "id">) => void = () => {};
export const toast = {
  ok: (text: string) => pushToast({ text, tone: "ok" }),
  error: (text: string) => pushToast({ text, tone: "error" }),
};
export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    pushToast = (t) => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x, { ...t, id }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.tone === "error" ? 7000 : 4500);
    };
  }, []);
  return (
    <div className="fixed bottom-4 right-4 z-[60] space-y-2 w-88 max-w-[90vw]" aria-live="polite" role="status">
      {items.map((t) => (
        <div key={t.id} className={cx("border px-3 py-2.5 bg-bg text-[13.5px] shadow-md rounded-sm flex gap-2 items-start",
          t.tone === "error" ? "border-danger text-danger" : "border-line-strong")}>
          {t.tone === "error" ? <OctagonAlert size={15} className="mt-0.5 shrink-0" aria-hidden /> : <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-ok" aria-hidden />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- data table
export type Column<T> = {
  key: string;
  label: string;
  render?: (row: T) => ReactNode;
  sort?: (row: T) => string | number;
  className?: string;
  width?: string;
  /** Right-align numbers (also applies tabular figures). */
  align?: "right";
  /** Disable sorting for this column. */
  noSort?: boolean;
};
export function DataTable<T extends { id?: any }>({ rows, columns, filter = true, onRowClick, empty, rowKey, initialSort, selectable, selected, onSelect, maxHeight, caption }: {
  rows: T[]; columns: Column<T>[]; filter?: boolean; onRowClick?: (r: T) => void; empty?: ReactNode;
  rowKey?: (r: T) => any; initialSort?: { key: string; dir: 1 | -1 };
  selectable?: boolean; selected?: Set<any>; onSelect?: (s: Set<any>) => void;
  /** Scroll height of the table body; the header stays visible (sticky) while scrolling. */
  maxHeight?: string;
  caption?: string;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(initialSort ?? null);
  const key = rowKey ?? ((r: any) => r.id);
  const shown = useMemo(() => {
    let r = rows;
    if (q) {
      const ql = q.toLowerCase();
      r = r.filter((row) => JSON.stringify(row).toLowerCase().includes(ql));
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      const getter = col?.sort ?? ((row: any) => row[sort.key] ?? "");
      r = [...r].sort((a, b) => {
        const va = getter(a), vb = getter(b);
        return (va > vb ? 1 : va < vb ? -1 : 0) * sort.dir;
      });
    }
    return r;
  }, [rows, q, sort, columns]);
  const allSel = selectable && shown.length > 0 && shown.every((r) => selected?.has(key(r)));
  return (
    <div>
      {filter && rows.length > 6 && (
        <div className="mb-3 flex items-center gap-3">
          <div className="max-w-xs w-full"><Input placeholder="Filter rows…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter table rows" /></div>
          {q && <span className="text-[12.5px] text-muted num">{shown.length} of {rows.length}</span>}
        </div>
      )}
      <div className="overflow-auto border border-line rounded-sm" style={{ maxHeight: maxHeight ?? "calc(100vh - 220px)" }}>
        <table className="ds">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>
              {selectable && (
                <th className="w-8">
                  <input type="checkbox" aria-label="Select all rows" checked={!!allSel} onChange={(e) => {
                    const s = new Set(selected);
                    shown.forEach((r) => (e.target.checked ? s.add(key(r)) : s.delete(key(r))));
                    onSelect?.(s);
                  }} />
                </th>
              )}
              {columns.map((c) => {
                const active = sort?.key === c.key;
                const sortable = !c.noSort;
                return (
                  <th key={c.key} style={{ width: c.width }} className={cx(c.align === "right" && "text-right", c.className)}
                    aria-sort={active ? (sort!.dir === 1 ? "ascending" : "descending") : sortable ? "none" : undefined}>
                    {sortable ? (
                      <button type="button" className={cx("inline-flex items-center gap-1 hover:text-ink", active && "text-ink", c.align === "right" && "flex-row-reverse")}
                        onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: (s.dir * -1) as 1 | -1 } : { key: c.key, dir: 1 }))}>
                        {c.label}
                        {active ? (sort!.dir === 1 ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />)
                          : <ChevronsUpDown size={12} className="opacity-40" aria-hidden />}
                      </button>
                    ) : c.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={key(r)} onClick={onRowClick ? () => onRowClick(r) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={onRowClick ? (e) => { if (e.key === "Enter") onRowClick(r); } : undefined}
                className={onRowClick ? "cursor-pointer focus-visible:outline-2" : ""}>
                {selectable && (
                  <td onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" aria-label="Select row" checked={selected?.has(key(r)) ?? false} onChange={(e) => {
                      const s = new Set(selected);
                      e.target.checked ? s.add(key(r)) : s.delete(key(r));
                      onSelect?.(s);
                    }} />
                  </td>
                )}
                {columns.map((c) => <td key={c.key} className={cx(c.align === "right" && "text-right num", c.className)}>{c.render ? c.render(r) : (r as any)[c.key] ?? "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <div className="p-5 text-muted text-[13px] text-center">{empty ?? "No records."}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- misc
export function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[150px_1fr] gap-x-4 gap-y-2 text-[13.5px]">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 break-words">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

const AVATAR_SHADES = ["#e4e4e0", "#d6d6d1", "#cbcbc5", "#ececea", "#dcdcd6"];
/**
 * Initials avatar (no photos are invented). `online` must come from the live connection only;
 * leave it undefined when presence is unknown.
 */
export function Avatar({ name, size = 24, online }: { name?: string; size?: number; online?: boolean }) {
  const ini = (name ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const shade = AVATAR_SHADES[[...(name ?? "")].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_SHADES.length];
  return (
    <span className="relative inline-flex shrink-0" title={name}>
      <span className="inline-flex items-center justify-center rounded-full text-[#1f1f1f] font-semibold border border-black/5"
        style={{ width: size, height: size, background: shade, fontSize: Math.max(9, Math.round(size * 0.38)) }} aria-hidden>{ini}</span>
      {online !== undefined && (
        <span className={cx("absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-bg", online ? "bg-ok" : "bg-line-strong")}
          style={{ width: Math.max(8, size * 0.32), height: Math.max(8, size * 0.32) }}>
          <span className="sr-only">{online ? "Online" : "Offline"}</span>
        </span>
      )}
    </span>
  );
}

export function DemoBanner({ text }: { text?: string }) {
  return (
    <div className="bg-primary text-on-primary text-[12.5px] text-center py-1 font-medium">
      {text || "Demo mode — the records shown are fictional. Remove them in System → Settings before production use."}
    </div>
  );
}
