/**
 * Dialogue Studio OS UI kit — compact, thin borders, minimal rounding, no gradients.
 * Every page should build from these primitives so the design stays consistent.
 */
import { useEffect, useMemo, useState, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes,
  type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, X } from "lucide-react";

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
export const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });

// ---------------------------------------------------------------- buttons & inputs
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "default" | "ghost" | "danger"; size?: "sm" | "md"; icon?: ReactNode };
export function Button({ variant = "default", size = "md", icon, className, children, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      className={cx(
        "inline-flex items-center gap-1.5 border rounded-sm font-medium whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed",
        size === "sm" ? "h-7 px-2 text-xs" : "h-8 px-3 text-[13px]",
        variant === "primary" && "bg-primary text-on-primary border-primary hover:opacity-90",
        variant === "default" && "bg-bg border-line-strong hover:bg-surface",
        variant === "ghost" && "border-transparent hover:bg-surface",
        variant === "danger" && "bg-bg border-danger text-danger hover:bg-surface",
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

const inputCls = "w-full h-8 px-2 border border-line-strong rounded-sm bg-bg text-[13px] placeholder:text-muted";
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cx("w-full px-2 py-1.5 border border-line-strong rounded-sm bg-bg text-[13px] min-h-[70px]", p.className)} />
);
export function Select({ options, placeholder, ...p }: SelectHTMLAttributes<HTMLSelectElement> & {
  options: (string | { value: string | number; label: string })[]; placeholder?: string;
}) {
  return (
    <select {...p} className={cx(inputCls, "pr-6", p.className)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => typeof o === "string"
        ? <option key={o} value={o}>{titleCase(o)}</option>
        : <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="label-caps block mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted mt-0.5">{hint}</span>}
    </label>
  );
}
export function Checkbox({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--ds-text)]" />
      <span>{label}</span>
    </label>
  );
}

// ---------------------------------------------------------------- layout
export function PageHeader({ title, subtitle, actions, crumbs }: {
  title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; crumbs?: { label: string; to?: string }[];
}) {
  return (
    <div className="border-b border-line px-6 pt-4 pb-3 bg-bg">
      {crumbs && (
        <nav className="text-[11px] text-muted mb-1 flex gap-1 flex-wrap" aria-label="Breadcrumb">
          {crumbs.map((c, i) => (
            <span key={i} className="flex gap-1">
              {c.to ? <Link to={c.to} className="hover:underline">{c.label}</Link> : <span>{c.label}</span>}
              {i < crumbs.length - 1 && <span>/</span>}
            </span>
          ))}
        </nav>
      )}
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-[19px] font-semibold tracking-tight leading-tight">{title}</h1>
          {subtitle && <div className="text-muted text-[12px] mt-0.5">{subtitle}</div>}
        </div>
        {actions && <div className="flex gap-2 flex-wrap">{actions}</div>}
      </div>
    </div>
  );
}
export const Page = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cx("p-6 space-y-5", className)}>{children}</div>
);
export function Panel({ title, actions, children, className, pad = true }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean;
}) {
  return (
    <section className={cx("border border-line bg-bg rounded-sm", className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between px-3 h-9 border-b border-line">
          <h2 className="label-caps !text-ink">{title}</h2>
          <div className="flex gap-1">{actions}</div>
        </header>
      )}
      <div className={pad ? "p-3" : ""}>{children}</div>
    </section>
  );
}
export function Stat({ label, value, to, tone }: { label: string; value: ReactNode; to?: string; tone?: "danger" | "warn" | "ok" }) {
  const inner = (
    <div className="border border-line px-3 py-2.5 bg-bg hover:bg-surface h-full">
      <div className="label-caps">{label}</div>
      <div className={cx("text-[22px] font-semibold num leading-tight mt-0.5", tone === "danger" && "text-danger",
        tone === "warn" && "text-warn", tone === "ok" && "text-ok")}>{value}</div>
    </div>
  );
  return to ? <Link to={to}>{inner}</Link> : inner;
}
export const Empty = ({ children = "Nothing here yet." }: { children?: ReactNode }) => (
  <div className="text-muted text-[12px] py-6 text-center border border-dashed border-line">{children}</div>
);
export const Spinner = () => <div className="text-muted text-[12px] py-4">Loading…</div>;
export function ErrorBox({ error }: { error: any }) {
  if (!error) return null;
  return <div className="border border-danger text-danger px-3 py-2 text-[12px] bg-bg">{String(error?.message ?? error)}</div>;
}

// ---------------------------------------------------------------- status
const STATUS_TONE: Record<string, string> = {
  todo: "muted", in_progress: "info", blocked: "danger", submitted: "warn", revision_required: "danger", approved: "ok",
  completed: "ok", cancelled: "muted", active: "info", inquiry: "muted", proposal: "warn", on_hold: "warn",
  archived: "muted", pending: "warn", rejected: "danger", sent: "info", draft: "muted", issued: "ok", wip: "muted",
  shared: "info", under_review: "warn", superseded: "muted", missing: "danger", online: "ok", disconnected: "danger",
  scanning: "info", suggested: "warn", excluded: "muted", open: "warn", resolved: "ok", answered: "ok", closed: "muted",
  pending_approval: "warn", verified: "ok", failed: "danger", potential: "muted", previous: "muted", inactive: "muted",
};
export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  const t = tone ?? "muted";
  return (
    <span className={cx("inline-flex items-center h-[18px] px-1.5 text-[10.5px] font-semibold uppercase tracking-wide border rounded-sm whitespace-nowrap",
      t === "muted" && "text-muted border-line-strong",
      t === "info" && "text-info border-info",
      t === "warn" && "text-warn border-warn",
      t === "danger" && "text-danger border-danger",
      t === "ok" && "text-ok border-ok",
      t === "solid" && "bg-primary text-on-primary border-primary")}>
      {children}
    </span>
  );
}
export const Status = ({ value }: { value?: string }) => value ? <Badge tone={STATUS_TONE[value]}>{titleCase(value)}</Badge> : null;
export const Priority = ({ value }: { value?: string }) =>
  value && value !== "normal" ? <Badge tone={value === "urgent" ? "danger" : value === "high" ? "warn" : "muted"}>{value}</Badge> : null;

export function Progress({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(100, value || 0));
  return (
    <div className={cx("h-1.5 bg-surface-2 w-full", className)} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full bg-primary" style={{ width: `${v}%` }} />
    </div>
  );
}

// ---------------------------------------------------------------- tabs / modal / toast
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string; count?: number }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div className="flex gap-0 border-b border-line overflow-x-auto" role="tablist">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}
          className={cx("px-3 h-9 text-[12.5px] border-b-2 -mb-px whitespace-nowrap",
            value === t.key ? "border-primary font-semibold" : "border-transparent text-muted hover:text-ink")}>
          {t.label}{t.count != null && <span className="ml-1 text-muted num">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-[8vh] px-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}
        className={cx("bg-bg border border-line-strong w-full max-h-[84vh] flex flex-col shadow-sm", wide ? "max-w-3xl" : "max-w-lg")}>
        <header className="flex items-center justify-between px-4 h-11 border-b border-line">
          <h3 className="font-semibold">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="p-1 hover:bg-surface"><X size={16} /></button>
        </header>
        <div className="p-4 overflow-y-auto space-y-3">{children}</div>
        {footer && <footer className="px-4 py-3 border-t border-line flex justify-end gap-2">{footer}</footer>}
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
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4500);
    };
  }, []);
  return (
    <div className="fixed bottom-4 right-4 z-[60] space-y-2 w-80" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={cx("border px-3 py-2 bg-bg text-[12.5px] shadow-sm", t.tone === "error" ? "border-danger text-danger" : "border-line-strong")}>
          {t.text}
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
};
export function DataTable<T extends { id?: any }>({ rows, columns, filter = true, onRowClick, empty, rowKey, initialSort, selectable, selected, onSelect }: {
  rows: T[]; columns: Column<T>[]; filter?: boolean; onRowClick?: (r: T) => void; empty?: ReactNode;
  rowKey?: (r: T) => any; initialSort?: { key: string; dir: 1 | -1 };
  selectable?: boolean; selected?: Set<any>; onSelect?: (s: Set<any>) => void;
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
  return (
    <div>
      {filter && rows.length > 6 && (
        <div className="mb-2 max-w-xs"><Input placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter table" /></div>
      )}
      <div className="overflow-x-auto border border-line">
        <table className="ds">
          <thead>
            <tr>
              {selectable && <th className="w-6" />}
              {columns.map((c) => (
                <th key={c.key} style={{ width: c.width }} className={cx("cursor-pointer", c.className)}
                  onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: (s.dir * -1) as 1 | -1 } : { key: c.key, dir: 1 }))}>
                  <span className="inline-flex items-center gap-1">{c.label}
                    {sort?.key === c.key && (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={key(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={onRowClick ? "cursor-pointer" : ""}>
                {selectable && (
                  <td onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={selected?.has(key(r)) ?? false} onChange={(e) => {
                      const s = new Set(selected);
                      e.target.checked ? s.add(key(r)) : s.delete(key(r));
                      onSelect?.(s);
                    }} />
                  </td>
                )}
                {columns.map((c) => <td key={c.key} className={c.className}>{c.render ? c.render(r) : (r as any)[c.key] ?? "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <div className="p-4 text-muted text-[12px]">{empty ?? "No records."}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- misc
export function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 break-words">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Avatar({ name, size = 22 }: { name?: string; size?: number }) {
  const ini = (name ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  return (
    <span className="inline-flex items-center justify-center border border-line-strong bg-surface text-[10px] font-semibold shrink-0"
      style={{ width: size, height: size }} title={name}>{ini}</span>
  );
}

export function DemoBanner() {
  return (
    <div className="bg-primary text-on-primary text-[11px] tracking-wide text-center py-0.5 uppercase font-semibold">
      Demo mode — fictional demonstration records. Remove them in System → Settings before production use.
    </div>
  );
}
