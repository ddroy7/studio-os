import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { get, post } from "../services/api";
import { Button, Empty, ErrorBox, Page, PageHeader, Panel, Spinner, Stat, fmtDate, fmtTime } from "../components/ui";
import { DecideModal, shortDay, useAct } from "./admin/shared";

type Pending = { url: string; body: (approve: boolean, note: string) => any; title: string; approve: boolean; requireNote?: boolean };
const INV = ["approvals", "leave", "timesheets", "corrections", "attendance", "notifications", "tasks"];

export default function Approvals() {
  const q = useQuery({ queryKey: ["approvals"], queryFn: () => get<any>("/approvals") });
  const [dec, setDec] = useState<Pending | null>(null);
  const act = useAct((a: { url: string; body: any }) => post(a.url, a.body), { ok: "Done", invalidate: INV, onDone: () => setDec(null) });
  const d = q.data ?? {};
  const ask = (p: Pending) => setDec(p);

  // group timesheet entries per person
  const tsGroups = new Map<number, { user: any; ids: number[]; hours: number; dates: string[] }>();
  (d.timesheets ?? []).forEach((e: any) => {
    const g = tsGroups.get(e.user_id) ?? { user: e.user, ids: [], hours: 0, dates: [] };
    g.ids.push(e.id); g.hours += e.hours || 0; g.dates.push(e.work_date);
    tsGroups.set(e.user_id, g);
  });
  const counts = {
    tasks: d.task_reviews?.length ?? 0, leave: d.leave?.length ?? 0, att: d.attendance_corrections?.length ?? 0,
    ts: tsGroups.size, tr: d.transmittals?.length ?? 0, dr: d.drawings?.length ?? 0, fa: d.file_access?.length ?? 0,
  };
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHeader title="Approvals" subtitle="Everything waiting for your decision" />
      <Page>
        <ErrorBox error={q.error} />
        {q.isLoading ? <Spinner /> : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
              <Stat label="Task reviews" value={counts.tasks} /><Stat label="Leave" value={counts.leave} />
              <Stat label="Attendance" value={counts.att} /><Stat label="Timesheets" value={counts.ts} />
              <Stat label="Transmittals" value={counts.tr} /><Stat label="Drawings" value={counts.dr} />
              <Stat label="File access" value={counts.fa} />
            </div>
            {total === 0 && <Empty>Nothing is waiting for you.</Empty>}

            <Section title="Task deliverables to review" rows={d.task_reviews} render={(t: any) => (
              <Row key={t.id} main={<Link className="hover:underline font-medium" to={`/tasks/${t.id}`}>{t.title}</Link>}
                sub={`Submitted by ${(t.assignees ?? []).join(", ") || "—"}`}
                actions={<Link to={`/tasks/${t.id}`}><Button size="sm">Open review</Button></Link>} />)} />

            <Section title="Leave requests" rows={d.leave} render={(l: any) => (
              <Row key={l.id} main={<span className="font-medium">{l.user?.name} — {l.category}</span>}
                sub={`${fmtDate(l.start_date)} → ${fmtDate(l.end_date)} · ${l.days} working day(s)${l.reason ? ` · ${l.reason}` : ""}`}
                actions={<Decide onApprove={() => ask({ url: `/leave/${l.id}/decide`, body: (approve, note) => ({ approve, note }), title: `Approve leave — ${l.user?.name}`, approve: true })}
                  onReject={() => ask({ url: `/leave/${l.id}/decide`, body: (approve, note) => ({ approve, note }), title: `Reject leave — ${l.user?.name}`, approve: false, requireNote: true })} />} />)} />

            <Section title="Attendance corrections" rows={d.attendance_corrections} render={(c: any) => (
              <Row key={c.id} main={<span className="font-medium">{c.user?.name} — {fmtDate(c.work_date)}</span>}
                sub={`${fmtTime(c.check_in)}–${fmtTime(c.check_out)} · ${c.mode} · ${c.reason}`}
                actions={<Decide onApprove={() => ask({ url: `/attendance/corrections/${c.id}/decide`, body: (approve, note) => ({ approve, note }), title: "Approve correction", approve: true })}
                  onReject={() => ask({ url: `/attendance/corrections/${c.id}/decide`, body: (approve, note) => ({ approve, note }), title: "Reject correction", approve: false })} />} />)} />

            <Section title="Timesheets" rows={[...tsGroups.values()]} render={(g: any) => (
              <Row key={g.user?.id} main={<span className="font-medium">{g.user?.name} — <span className="num">{g.hours.toFixed(2)} h</span></span>}
                sub={`${g.ids.length} entries · ${[...new Set<string>(g.dates)].sort().map(shortDay).join(", ")}`}
                actions={<>
                  <Link to="/timesheets"><Button size="sm" variant="ghost">Details</Button></Link>
                  <Decide onApprove={() => ask({ url: "/timesheets/decide", body: (approve, note) => ({ entry_ids: g.ids, approve, note }), title: `Approve ${g.ids.length} entries — ${g.user?.name}`, approve: true })}
                    onReject={() => ask({ url: "/timesheets/decide", body: (approve, note) => ({ entry_ids: g.ids, approve, note }), title: `Return timesheet — ${g.user?.name}`, approve: false, requireNote: true })} />
                </>} />)} />

            <Section title="Transmittals awaiting approval" rows={d.transmittals} render={(t: any) => (
              <Row key={t.id} main={<Link className="hover:underline font-medium" to={`/transmittals/${t.id}`}>{t.number} — {t.subject}</Link>}
                sub="Approving freezes immutable snapshots of every listed file"
                actions={<>
                  <Link to={`/transmittals/${t.id}`}><Button size="sm" variant="ghost">Open</Button></Link>
                  <Button size="sm" onClick={() => confirm(`Approve transmittal ${t.number}? File snapshots will be frozen.`) && act.mutate({ url: `/transmittals/${t.id}/approve`, body: {} })}>Approve</Button>
                </>} />)} />

            <Section title="Drawings under review" rows={d.drawings} render={(x: any) => (
              <Row key={x.id} main={<span className="font-medium">{x.number} — {x.title}</span>}
                actions={<>
                  <Link to={`/projects/${x.project_id}?tab=drawings`}><Button size="sm" variant="ghost">Open project</Button></Link>
                  <Button size="sm" onClick={() => confirm(`Approve drawing ${x.number}?`) && act.mutate({ url: `/drawings/${x.id}/state`, body: { status: "approved" } })}>Approve</Button>
                </>} />)} />

            <Section title="File access requests" rows={d.file_access} render={(r: any) => (
              <Row key={r.id} main={<span className="font-medium">{r.user?.name} → {r.file?.name}</span>}
                sub={`${(r.actions ?? []).join(", ") || "access"}${r.reason ? ` · ${r.reason}` : ""} · ${r.file?.rel_path ?? ""}`}
                actions={<Decide onApprove={() => ask({ url: `/files/access-requests/${r.id}/decide`, body: (approve, note) => ({ approve, note }), title: "Grant file access", approve: true })}
                  onReject={() => ask({ url: `/files/access-requests/${r.id}/decide`, body: (approve, note) => ({ approve, note }), title: "Decline file access", approve: false })} />} />)} />

            <p className="text-[11.5px] text-muted">Project phase sign-offs are approved from the project's Timeline tab.</p>
          </>
        )}
      </Page>
      {dec && <DecideModal open onClose={() => setDec(null)} title={dec.title} approve={dec.approve} requireNote={dec.requireNote}
        busy={act.isPending} onSubmit={(note) => act.mutate({ url: dec.url, body: dec.body(dec.approve, note) })} />}
    </>
  );
}

function Section({ title, rows, render }: { title: string; rows?: any[]; render: (r: any) => ReactNode }) {
  if (!rows?.length) return null;
  return (
    <Panel title={`${title} · ${rows.length}`} pad={false}>
      <ul className="divide-y divide-line">{rows.map(render)}</ul>
    </Panel>
  );
}

function Row({ main, sub, actions }: { main: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <div className="flex-1 min-w-0 text-[13px]">
        <div className="truncate">{main}</div>
        {sub && <div className="text-[11.5px] text-muted truncate">{sub}</div>}
      </div>
      <div className="flex gap-1 shrink-0">{actions}</div>
    </li>
  );
}

function Decide({ onApprove, onReject }: { onApprove: () => void; onReject: () => void }) {
  return (<>
    <Button size="sm" onClick={onApprove}>Approve</Button>
    <Button size="sm" variant="danger" onClick={onReject}>Reject</Button>
  </>);
}
