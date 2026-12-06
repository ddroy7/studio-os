import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarClock, CalendarOff, Check, ClipboardCheck, FileKey, Inbox, PenTool, Send, Timer, X } from "lucide-react";
import { get, post } from "../services/api";
import { Badge, Button, Empty, ErrorBox, Page, PageHeader, Panel, Spinner, Tabs, fmtDate, fmtTime, sentence } from "../components/ui";
import { DecideModal, shortDay, useAct } from "./admin/shared";

type Pending = { url: string; body: (approve: boolean, note: string) => any; title: string; approve: boolean; requireNote?: boolean };
const INV = ["approvals", "leave", "timesheets", "corrections", "attendance", "notifications", "tasks"];

type GroupKey = "tasks" | "leave" | "attendance" | "timesheets" | "transmittals" | "drawings" | "files";
const GROUPS: { key: GroupKey; label: string; title: string; icon: ReactNode; empty: string; hint?: string }[] = [
  { key: "tasks", label: "Task reviews", title: "Task deliverables to review", icon: <ClipboardCheck size={15} />, empty: "No task deliverables are waiting for your review.",
    hint: "Approve or request a revision on the task page, where the submitted file version is checked." },
  { key: "leave", label: "Leave", title: "Leave requests", icon: <CalendarOff size={15} />, empty: "No leave requests are waiting." },
  { key: "attendance", label: "Attendance", title: "Attendance corrections", icon: <CalendarClock size={15} />, empty: "No attendance corrections are waiting." },
  { key: "timesheets", label: "Timesheets", title: "Submitted timesheets", icon: <Timer size={15} />, empty: "No timesheets are waiting.",
    hint: "Grouped per person. Approving or returning applies to all listed entries for that person." },
  { key: "transmittals", label: "Transmittals", title: "Transmittals awaiting approval", icon: <Send size={15} />, empty: "No transmittals are waiting.",
    hint: "Approving freezes immutable snapshots of every listed file." },
  { key: "drawings", label: "Drawings", title: "Drawings under review", icon: <PenTool size={15} />, empty: "No drawings are under review." },
  { key: "files", label: "File access", title: "File access requests", icon: <FileKey size={15} />, empty: "No file access requests are waiting." },
];

export default function Approvals() {
  const q = useQuery({ queryKey: ["approvals"], queryFn: () => get<any>("/approvals") });
  const [sp, setSp] = useSearchParams();
  const [dec, setDec] = useState<Pending | null>(null);
  const act = useAct((a: { url: string; body: any }) => post(a.url, a.body), { ok: "Decision recorded", invalidate: INV, onDone: () => setDec(null) });
  const d = q.data ?? {};
  const ask = (p: Pending) => setDec(p);
  /** True while the given endpoint is being called (row-level loading state). */
  const busyFor = (url: string) => act.isPending && act.variables?.url === url;

  // group timesheet entries per person
  const tsGroups = new Map<number, { user: any; ids: number[]; hours: number; dates: string[] }>();
  (d.timesheets ?? []).forEach((e: any) => {
    const g = tsGroups.get(e.user_id) ?? { user: e.user, ids: [], hours: 0, dates: [] };
    g.ids.push(e.id); g.hours += e.hours || 0; g.dates.push(e.work_date);
    tsGroups.set(e.user_id, g);
  });
  // The API only returns the keys this user may decide on; groups without a key are hidden, not shown as empty.
  const rowsOf: Record<GroupKey, any[] | undefined> = {
    tasks: d.task_reviews, leave: d.leave, attendance: d.attendance_corrections,
    timesheets: d.timesheets ? [...tsGroups.values()] : undefined, transmittals: d.transmittals, drawings: d.drawings, files: d.file_access,
  };
  const visible = GROUPS.filter((g) => rowsOf[g.key] !== undefined);
  const total = visible.reduce((a, g) => a + (rowsOf[g.key]?.length ?? 0), 0);
  const want = sp.get("type") as GroupKey | "all" | null;
  const tab: GroupKey | "all" = want && (want === "all" || visible.some((g) => g.key === want)) ? want : "all";
  const setTab = (k: GroupKey | "all") => { const n = new URLSearchParams(sp); if (k === "all") n.delete("type"); else n.set("type", k); setSp(n, { replace: true }); };
  const shown = tab === "all" ? visible.filter((g) => (rowsOf[g.key]?.length ?? 0) > 0) : visible.filter((g) => g.key === tab);

  const decideRow = (url: string, who: string, what: string, body: Pending["body"], opts: { rejectLabel?: string; requireNote?: boolean } = {}) => (
    <Decide busy={busyFor(url)} disabled={act.isPending} rejectLabel={opts.rejectLabel}
      onApprove={() => ask({ url, body, title: `Approve ${what} — ${who}`, approve: true })}
      onReject={() => ask({ url, body, title: `${opts.rejectLabel ?? "Reject"} ${what} — ${who}`, approve: false, requireNote: opts.requireNote })} />
  );

  const render: Record<GroupKey, (r: any) => ReactNode> = {
    tasks: (t) => (
      <Row key={t.id} main={<Link className="hover:underline font-medium" to={`/tasks/${t.id}`}>{t.title}</Link>}
        sub={`Submitted by ${(t.assignees ?? []).join(", ") || "—"}`} status={<Badge tone="warn">Waiting for review</Badge>}
        actions={<Link to={`/tasks/${t.id}`} className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 text-[13px] font-medium border rounded-sm bg-primary text-on-primary border-primary hover:opacity-90">
          <ClipboardCheck size={13} aria-hidden />Review</Link>} />),
    leave: (l) => {
      const url = `/leave/${l.id}/decide`;
      return <Row key={l.id} main={<span className="font-medium">{l.user?.name} — {sentence(l.category) || "Leave"}</span>}
        sub={<><span className="num">{fmtDate(l.start_date)} → {fmtDate(l.end_date)} · {l.days} working day{l.days === 1 ? "" : "s"}</span>{l.reason ? ` · ${l.reason}` : ""}</>}
        status={<Badge tone="warn">Pending</Badge>}
        actions={decideRow(url, l.user?.name ?? "", "leave", (approve, note) => ({ approve, note }), { requireNote: true })} />;
    },
    attendance: (c) => {
      const url = `/attendance/corrections/${c.id}/decide`;
      return <Row key={c.id} main={<span className="font-medium">{c.user?.name} — {fmtDate(c.work_date)}</span>}
        sub={<><span className="num">{fmtTime(c.check_in)}–{fmtTime(c.check_out)}</span> · {sentence(c.mode)}{c.reason ? ` · ${c.reason}` : ""}</>}
        status={<Badge tone="warn">Pending</Badge>}
        actions={decideRow(url, c.user?.name ?? "", "correction", (approve, note) => ({ approve, note }))} />;
    },
    timesheets: (g) => (
      <Row key={g.user?.id} main={<span className="font-medium">{g.user?.name} — <span className="num">{g.hours.toFixed(2)} h</span></span>}
        sub={`${g.ids.length} ${g.ids.length === 1 ? "entry" : "entries"} · ${[...new Set<string>(g.dates)].sort().map(shortDay).join(", ")}`}
        status={<Badge tone="warn">Submitted</Badge>}
        actions={<>
          <Link to="/timesheets" className="inline-flex items-center h-8 px-2.5 text-[13px] font-medium rounded-sm hover:bg-surface">Details</Link>
          <Decide busy={act.isPending && act.variables?.url === "/timesheets/decide" && sameIds(act.variables?.body?.entry_ids, g.ids)} disabled={act.isPending} rejectLabel="Return"
            onApprove={() => ask({ url: "/timesheets/decide", body: (approve, note) => ({ entry_ids: g.ids, approve, note }), title: `Approve ${g.ids.length} ${g.ids.length === 1 ? "entry" : "entries"} — ${g.user?.name}`, approve: true })}
            onReject={() => ask({ url: "/timesheets/decide", body: (approve, note) => ({ entry_ids: g.ids, approve, note }), title: `Return timesheet — ${g.user?.name}`, approve: false, requireNote: true })} />
        </>} />),
    transmittals: (t) => {
      const url = `/transmittals/${t.id}/approve`;
      return <Row key={t.id} main={<Link className="hover:underline font-medium" to={`/transmittals/${t.id}`}>{t.number} — {t.subject}</Link>}
        sub="Approving freezes immutable snapshots of every listed file" status={<Badge tone="warn">Pending approval</Badge>}
        actions={<>
          <Link to={`/transmittals/${t.id}`} className="inline-flex items-center h-8 px-2.5 text-[13px] font-medium rounded-sm hover:bg-surface">Open</Link>
          <Button size="sm" variant="primary" icon={<Check size={13} />} loading={busyFor(url)} disabled={act.isPending}
            onClick={() => confirm(`Approve transmittal ${t.number}? File snapshots will be frozen.`) && act.mutate({ url, body: {} })}>Approve</Button>
        </>} />;
    },
    drawings: (x) => {
      const url = `/drawings/${x.id}/state`;
      return <Row key={x.id} main={<span className="font-medium">{x.number} — {x.title}</span>} status={<Badge tone="warn">Under review</Badge>}
        actions={<>
          <Link to={`/projects/${x.project_id}?tab=drawings`} className="inline-flex items-center h-8 px-2.5 text-[13px] font-medium rounded-sm hover:bg-surface">Open project</Link>
          <Button size="sm" variant="primary" icon={<Check size={13} />} loading={busyFor(url)} disabled={act.isPending}
            onClick={() => confirm(`Approve drawing ${x.number}?`) && act.mutate({ url, body: { status: "approved" } })}>Approve</Button>
        </>} />;
    },
    files: (r) => {
      const url = `/files/access-requests/${r.id}/decide`;
      return <Row key={r.id} main={<span className="font-medium">{r.user?.name} → {r.file?.name}</span>}
        sub={`${(r.actions ?? []).map(sentence).join(", ") || "Access"}${r.reason ? ` · ${r.reason}` : ""}${r.file?.rel_path ? ` · ${r.file.rel_path}` : ""}`}
        status={<Badge tone="warn">Requested</Badge>}
        actions={<Decide busy={busyFor(url)} disabled={act.isPending} approveLabel="Grant" rejectLabel="Decline"
          onApprove={() => ask({ url, body: (approve, note) => ({ approve, note }), title: "Grant file access", approve: true })}
          onReject={() => ask({ url, body: (approve, note) => ({ approve, note }), title: "Decline file access", approve: false })} />} />;
    },
  };

  return (
    <>
      <PageHeader title="Approvals" subtitle={q.isLoading ? "Everything waiting for your decision"
        : total ? <span className="num">{total} {total === 1 ? "item is" : "items are"} waiting for your decision</span> : "Everything waiting for your decision"} />
      {!q.isLoading && visible.length > 0 && (
        <div className="px-6 bg-bg">
          <Tabs value={tab} onChange={setTab} tabs={[
            { key: "all" as const, label: "All", count: total },
            ...visible.map((g) => ({ key: g.key, label: g.label, count: rowsOf[g.key]?.length ?? 0 })),
          ]} />
        </div>
      )}
      <Page>
        <ErrorBox error={q.error} />
        {q.isLoading ? <Spinner /> : (
          <>
            {tab === "all" && total === 0 && <Empty icon={<Inbox size={22} />}>Nothing is waiting for you.</Empty>}
            {shown.map((g) => {
              const rows = rowsOf[g.key] ?? [];
              return (
                <Panel key={g.key} pad={false}
                  title={<span className="inline-flex items-center gap-2"><span className="text-muted" aria-hidden>{g.icon}</span>{g.title}
                    <span className="text-[12px] num px-1.5 rounded-full bg-surface-2 text-muted font-medium">{rows.length}</span></span>}
                  subtitle={g.hint}>
                  {rows.length ? <ul className="divide-y divide-line">{rows.map(render[g.key])}</ul>
                    : <div className="p-4"><Empty icon={<Check size={20} />}>{g.empty}</Empty></div>}
                </Panel>
              );
            })}
            <p className="text-[12.5px] text-muted">Project phase sign-offs are approved from the project's Timeline tab.</p>
          </>
        )}
      </Page>
      {dec && <DecideModal open onClose={() => setDec(null)} title={dec.title} approve={dec.approve} requireNote={dec.requireNote}
        busy={act.isPending} onSubmit={(note) => act.mutate({ url: dec.url, body: dec.body(dec.approve, note) })} />}
    </>
  );
}

const sameIds = (a?: number[], b?: number[]) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);

function Row({ main, sub, status, actions }: { main: ReactNode; sub?: ReactNode; status?: ReactNode; actions?: ReactNode }) {
  return (
    <li className="flex flex-wrap md:flex-nowrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="flex-1 min-w-[220px] text-[14px]">
        <div className="truncate">{main}</div>
        {sub && <div className="text-[12.5px] text-muted truncate">{sub}</div>}
      </div>
      {status && <div className="shrink-0">{status}</div>}
      <div className="flex gap-2 shrink-0 items-center">{actions}</div>
    </li>
  );
}

function Decide({ onApprove, onReject, busy, disabled, approveLabel = "Approve", rejectLabel = "Reject" }: {
  onApprove: () => void; onReject: () => void; busy?: boolean; disabled?: boolean; approveLabel?: string; rejectLabel?: string;
}) {
  return (<>
    <Button size="sm" variant="primary" icon={<Check size={13} />} loading={busy} disabled={disabled} onClick={onApprove}>{approveLabel}</Button>
    <Button size="sm" variant="danger" icon={<X size={13} />} disabled={disabled} onClick={onReject}>{rejectLabel}</Button>
  </>);
}
