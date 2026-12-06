/** Helpers shared by the People / Management / System pages. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Copy, AlertTriangle } from "lucide-react";
import { errMsg } from "../../services/api";
import { Button, Field, Input, Modal, SearchSelect, Textarea, cx, toast, type Option } from "../../components/ui";
import { useProjectsBrief, useUsers, type UserLite } from "../../components/pickers";

/** Mutation with toast feedback and query invalidation. */
export function useAct<A = void, R = any>(fn: (a: A) => Promise<R>, opts: {
  ok?: string | ((r: R) => string); invalidate?: (string | any[])[]; onDone?: (r: R, a: A) => void;
} = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, a) => {
      if (opts.ok) toast.ok(typeof opts.ok === "function" ? opts.ok(r) : opts.ok);
      (opts.invalidate ?? []).forEach((k) => qc.invalidateQueries({ queryKey: Array.isArray(k) ? k : [k] }));
      opts.onDone?.(r, a);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
}

/** `?new=1` deep link (QuickCreate) → open a create modal; closing clears the param. */
export function useNewParam(): [boolean, (v: boolean) => void] {
  const [sp, setSp] = useSearchParams();
  const flag = sp.get("new") === "1";
  const [open, setOpenState] = useState(flag);
  useEffect(() => { if (flag) setOpenState(true); }, [flag]);
  const setOpen = useCallback((v: boolean) => {
    setOpenState(v);
    if (!v && sp.get("new")) {
      const n = new URLSearchParams(sp);
      n.delete("new");
      setSp(n, { replace: true });
    }
  }, [sp, setSp]);
  return [open, setOpen];
}

/** A secret (temporary password) shown exactly once, with copy button and warning. */
export function OnceSecret({ value, label = "Temporary password", note }: { value: string; label?: string; note?: string }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.ok("Copied to clipboard");
    } catch {
      toast.error("Copy failed — select the text and copy manually");
    }
  };
  return (
    <div className="border border-warn/50 bg-warn-bg rounded-sm p-4 space-y-3">
      <div className="flex items-center gap-2 text-warn text-[13.5px] font-semibold">
        <AlertTriangle size={15} aria-hidden /> {label} — shown once
      </div>
      <div className="flex gap-2 items-center">
        <code className="flex-1 border border-line-strong rounded-sm px-3 h-9 flex items-center num select-all bg-bg text-[14px] font-mono">{value}</code>
        <Button icon={<Copy size={14} />} onClick={copy}>Copy</Button>
      </div>
      <p className="text-[12.5px] text-muted">
        {note ?? "It will not be displayed again. Hand it to the person privately; they must change it at next sign-in."}
      </p>
    </div>
  );
}

/** Modal asking the user to type an exact phrase before a destructive action. */
export function ConfirmTextModal({ open, onClose, title, phrase, warning, onConfirm, busy, confirmLabel = "Confirm" }: {
  open: boolean; onClose: () => void; title: string; phrase: string; warning: ReactNode;
  onConfirm: () => void; busy?: boolean; confirmLabel?: string;
}) {
  const [txt, setTxt] = useState("");
  const close = () => { setTxt(""); onClose(); };
  return (
    <Modal open={open} onClose={close} title={title} footer={<>
      <Button onClick={close} disabled={busy}>Cancel</Button>
      <Button variant="danger" disabled={txt !== phrase} loading={busy} onClick={() => { onConfirm(); setTxt(""); }}>
        {confirmLabel}</Button>
    </>}>
      <div className="border border-danger/40 bg-danger-bg rounded-sm text-[13px] p-3 space-y-1">{warning}</div>
      <Field label={`Type ${phrase} to confirm`} required hint="The text must match exactly, including capitals.">
        <Input value={txt} onChange={(e) => setTxt(e.target.value)} autoFocus aria-label={`Type ${phrase} to confirm`} autoComplete="off" />
      </Field>
    </Modal>
  );
}

/** Simple decision dialog (approve / reject with optional note). */
export function DecideModal({ open, onClose, title, approve, onSubmit, busy, requireNote }: {
  open: boolean; onClose: () => void; title: string; approve: boolean; onSubmit: (note: string) => void; busy?: boolean;
  requireNote?: boolean;
}) {
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const close = () => { setNote(""); setTried(false); onClose(); };
  const missing = !!requireNote && !note.trim();
  const go = () => {
    if (missing) { setTried(true); return; }
    onSubmit(note.trim());
  };
  return (
    <Modal open={open} onClose={close} title={title} footer={<>
      <Button onClick={close} disabled={busy}>Cancel</Button>
      <Button variant={approve ? "primary" : "danger"} loading={busy} onClick={go}>{approve ? "Approve" : "Reject"}</Button>
    </>}>
      <Field label={approve ? "Comment" : "Reason"} optional={!requireNote} required={requireNote}
        error={tried && missing ? "Please give a reason so the person knows what to change." : null}
        hint={approve ? "Shared with the requester." : "The requester sees this reason."}>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} aria-invalid={tried && missing ? true : undefined} />
      </Field>
    </Modal>
  );
}

// ---------------------------------------------------------------- form layout + searchable pickers
/**
 * Titled group of form fields in a responsive two-column grid (one column on narrow screens).
 * Use `className="sm:col-span-2"` on a Field to span both columns.
 */
export function FormSection({ title, description, children, className }: {
  title?: string; description?: ReactNode; children: ReactNode; className?: string;
}) {
  const id = useId();
  return (
    <section role="group" aria-labelledby={title ? id : undefined} className={cx("space-y-3 min-w-0", className)}>
      {(title || description) && (
        <div>
          {title && <h3 id={id} className="text-[15px] font-semibold text-ink">{title}</h3>}
          {description && <p className="text-[12.5px] text-muted mt-0.5">{description}</p>}
        </div>
      )}
      <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">{children}</div>
    </section>
  );
}

/** Searchable person picker (users directory). Same value contract as components/pickers UserSelect. */
export function UserSearchSelect({ value, onChange, placeholder = "Search people…", exclude = [], filter, ariaLabel, invalid }: {
  value: number | "" | null | undefined; onChange: (v: number | null) => void; placeholder?: string; exclude?: number[];
  filter?: (u: UserLite) => boolean; ariaLabel?: string; invalid?: boolean;
}) {
  const { data = [] } = useUsers();
  const opts: Option[] = data.filter((u) => !exclude.includes(u.id) && (!filter || filter(u)))
    .map((u) => ({ value: u.id, label: u.name, sub: u.designation || undefined }));
  return <SearchSelect options={opts} value={value ?? ""} onChange={(v) => onChange(v ? Number(v) : null)}
    placeholder={placeholder} ariaLabel={ariaLabel} invalid={invalid} />;
}

/** Searchable project picker (projects the user can see). */
export function ProjectSearchSelect({ value, onChange, placeholder = "Search projects…", includeClosed = true, ariaLabel }: {
  value: number | "" | null | undefined; onChange: (v: number | null) => void; placeholder?: string; includeClosed?: boolean; ariaLabel?: string;
}) {
  const { data = [] } = useProjectsBrief();
  const opts: Option[] = data.filter((p) => includeClosed || !["completed", "archived", "cancelled"].includes(p.status))
    .map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }));
  return <SearchSelect options={opts} value={value ?? ""} onChange={(v) => onChange(v ? Number(v) : null)}
    placeholder={placeholder} ariaLabel={ariaLabel} />;
}

/** Light-weight e-mail check for inline validation (the server remains authoritative). */
/** After a failed save attempt, move focus to the first invalid field in the open dialog. */
export const focusFirstInvalid = () =>
  setTimeout(() => document.querySelector<HTMLElement>('[role="dialog"] [aria-invalid="true"]')?.focus(), 0);

export const looksLikeEmail = (v: string) => !v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

// ---------------------------------------------------------------- dates
export const pad2 = (n: number) => String(n).padStart(2, "0");
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export const parseISO = (s: string) => new Date(s + "T00:00:00");
export const addDays = (s: string, n: number) => { const d = parseISO(s); d.setDate(d.getDate() + n); return isoDate(d); };
/** Monday of the week containing `s`. */
export const weekStart = (s: string) => { const d = parseISO(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return isoDate(d); };
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const shortDay = (s: string) => parseISO(s).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" });
export const monthLabel = (ym: string) => parseISO(ym + "-01").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
export const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
};
/** Days of a month as ISO strings. */
export const monthDays = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${ym}-${pad2(i + 1)}`);
};
/** Convert a local "YYYY-MM-DDTHH:mm" (office time) to ISO with the office offset (+06:00 for Asia/Dhaka). */
export const localToIso = (v: string, offset = "+06:00") => (v ? `${v}:00${offset}` : null);
export const hoursBetween = (a?: string | null, b?: string | null) =>
  a && b ? Math.round(((new Date(b).getTime() - new Date(a).getTime()) / 36e5) * 100) / 100 : null;

/**
 * Role → permission catalogue. Read-only mirror of backend/app/security/rbac.py ROLES
 * (the API exposes /roles and /permissions but no role→permission mapping).
 */
export const ROLE_PERMS: Record<string, string[] | "all"> = {
  super_admin: "all",
  admin: [
    "employees.manage", "employees.view_all", "projects.create", "projects.view_all", "projects.manage_all",
    "clients.view", "clients.manage", "consultants.manage", "tasks.manage_all", "tasks.approve_all",
    "transmittals.approve", "leave.approve", "timesheets.approve", "attendance.view_all", "reports.view",
    "audit.view", "announcements.post", "finance.view",
  ],
  project_manager: ["employees.view_all", "consultants.manage", "reports.view"],
  employee: [],
};
/** Permissions that can be granted individually (backend/app/api/people.py set_user_permissions). */
export const GRANTABLE = ["hr.view_private", "salary.view", "salary.manage", "finance.view", "clients.view", "leave.approve",
  "timesheets.approve", "transmittals.approve", "announcements.post", "reports.view", "attendance.view_all",
  "employees.manage", "storage.manage", "files.admin", "backup.manage"];

/** "+06:00"-style UTC offset of an IANA zone at the given moment (falls back to the browser offset). */
export function tzOffset(tz: string, at = new Date()): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" })
      .formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "";
    const m = part.match(/GMT([+-]\d{2}):?(\d{2})?/);
    if (m) return `${m[1]}:${m[2] ?? "00"}`;
    if (part === "GMT") return "+00:00";
  } catch { /* ignore */ }
  const o = -at.getTimezoneOffset();
  return `${o >= 0 ? "+" : "-"}${pad2(Math.floor(Math.abs(o) / 60))}:${pad2(Math.abs(o) % 60)}`;
}
