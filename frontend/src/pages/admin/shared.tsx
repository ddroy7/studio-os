/** Helpers shared by the People / Management / System pages. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Copy, AlertTriangle } from "lucide-react";
import { errMsg } from "../../services/api";
import { Button, Field, Input, Modal, toast } from "../../components/ui";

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
    <div className="border border-warn p-3 space-y-2">
      <div className="flex items-center gap-2 text-warn text-[12px] font-semibold">
        <AlertTriangle size={14} /> {label} — shown once
      </div>
      <div className="flex gap-2 items-center">
        <code className="flex-1 border border-line-strong px-2 h-8 flex items-center num select-all bg-surface text-[13px]">{value}</code>
        <Button size="sm" icon={<Copy size={13} />} onClick={copy}>Copy</Button>
      </div>
      <p className="text-[11.5px] text-muted">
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
      <Button onClick={close}>Cancel</Button>
      <Button variant="danger" disabled={txt !== phrase || busy} onClick={() => { onConfirm(); setTxt(""); }}>
        {busy ? "Working…" : confirmLabel}</Button>
    </>}>
      <div className="border border-danger text-[12.5px] p-3 space-y-1">{warning}</div>
      <Field label={`Type ${phrase} to confirm`}>
        <Input value={txt} onChange={(e) => setTxt(e.target.value)} autoFocus aria-label={`Type ${phrase} to confirm`} />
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
  const close = () => { setNote(""); onClose(); };
  return (
    <Modal open={open} onClose={close} title={title} footer={<>
      <Button onClick={close}>Cancel</Button>
      <Button variant={approve ? "primary" : "danger"} disabled={busy || (requireNote && !note.trim())}
        onClick={() => { onSubmit(note); setNote(""); }}>{approve ? "Approve" : "Reject"}</Button>
    </>}>
      <Field label={approve ? "Comment (optional)" : "Reason / comment"}>
        <textarea className="w-full px-2 py-1.5 border border-line-strong rounded-sm bg-bg text-[13px] min-h-[70px]"
          value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  );
}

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
