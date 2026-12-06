import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { get, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useLiveEvent } from "../hooks/useLive";
import {
  Badge, Button, ErrorBox, Page, PageHeader, Panel, Progress, Select, Spinner, Stat, Status, Tabs, cx, fmtDate, fmtDateTime,
  fmtSize, fmtTime, titleCase,
} from "../components/ui";
import { TaskTable, useAct, useQuickTaskActions } from "./project/shared";

export default function Dashboard() {
  const { has, me } = useAuth();
  const admin = has("reports.view");
  const [mode, setMode] = useState<"office" | "me">(admin ? "office" : "me");
  const qc = useQueryClient();
  useLiveEvent("notification", () => qc.invalidateQueries({ queryKey: ["dashboard"] }));
  const name = me?.employee?.preferred_name || me?.employee?.full_name || me?.user.username;
  return (
    <>
      <PageHeader title={admin && mode === "office" ? "Office dashboard" : `Good ${greeting()}, ${name}`}
        subtitle={new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka" })} />
      {admin && (
        <div className="px-6 bg-bg">
          <Tabs tabs={[{ key: "office", label: "Office overview" }, { key: "me", label: "My work" }]} value={mode} onChange={setMode} />
        </div>
      )}
      {admin && mode === "office" ? <AdminDashboard /> : <EmployeeDashboard />}
    </>
  );
}

const greeting = () => {
  const h = Number(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Dhaka" }));
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
};

// ================================================================ admin / PM
function AdminDashboard() {
  const { has } = useAuth();
  const { data: d, isLoading, error } = useQuery({ queryKey: ["dashboard", "admin"], queryFn: () => get<any>("/dashboard/admin"), refetchInterval: 60_000 });
  const audit = useQuery({ queryKey: ["dashboard", "audit"], queryFn: () => get<any[]>("/audit?limit=12"), enabled: has("audit.view") });
  if (isLoading) return <Page><Spinner /></Page>;
  if (error || !d) return <Page><ErrorBox error={error ?? "Unavailable"} /></Page>;
  const c = d.counts ?? {};
  const pendingApprovals = (c.pending_leave ?? 0) + (c.awaiting_review ?? 0) + (c.pending_drawing_approvals ?? 0);
  const projById = new Map<number, any>((d.project_progress ?? []).map((p: any) => [p.id, p]));
  return (
    <Page>
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
        <Stat label="Active projects" value={c.projects_active ?? 0} to="/projects" />
        <Stat label="Overdue tasks" value={c.overdue_tasks ?? 0} tone={c.overdue_tasks ? "danger" : undefined} to="/my-tasks" />
        <Stat label="Awaiting review" value={c.awaiting_review ?? 0} tone={c.awaiting_review ? "warn" : undefined} to="/approvals" />
        <Stat label="Pending approvals" value={pendingApprovals} tone={pendingApprovals ? "warn" : undefined} to="/approvals" />
        <Stat label="Present today" value={<span>{c.present_today ?? 0}<span className="text-muted text-[14px]">/{c.employees_active ?? 0}</span></span>} to="/attendance" />
        <Stat label="On leave today" value={c.on_leave_today ?? 0} to="/leave" />
        <Stat label="Pending leave" value={c.pending_leave ?? 0} tone={c.pending_leave ? "warn" : undefined} to="/approvals" />
        <Stat label="Unacknowledged transfers" value={c.unacknowledged_transfers ?? 0} tone={c.unacknowledged_transfers ? "warn" : undefined} to="/transfers" />
      </div>

      <div className="grid xl:grid-cols-[1fr_360px] gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <Panel title="Project progress" pad={false}>
            <table className="ds">
              <thead><tr><th>Project</th><th>Phase</th><th className="w-40">Progress</th><th className="text-right">Tasks done</th><th>Target</th><th>Status</th></tr></thead>
              <tbody>
                {(d.project_progress ?? []).map((p: any) => (
                  <tr key={p.id}>
                    <td><Link to={`/projects/${p.id}`} className="hover:underline"><span className="font-mono text-[11.5px] text-muted mr-1.5">{p.code}</span>{p.name}</Link></td>
                    <td className="text-[12px]">{p.phase || "—"}</td>
                    <td><div className="flex items-center gap-1.5"><Progress value={p.progress} /><span className="text-[11px] num text-muted w-8 text-right">{p.progress}%</span></div></td>
                    <td className="text-right num">{p.tasks_done}/{p.tasks_total}</td>
                    <td className="whitespace-nowrap">{fmtDate(p.target_date)}</td>
                    <td><Status value={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!(d.project_progress ?? []).length && <div className="p-3 text-muted text-[12px]">No active projects.</div>}
          </Panel>

          <Panel title="Team workload (planning, next 14 days)" pad={false}>
            <table className="ds">
              <thead><tr><th>Person</th><th>Projects</th><th className="text-right">Open tasks</th><th className="text-right">Due soon</th><th className="text-right">Overdue</th>
                <th className="text-right">Est. hours left</th><th className="text-right">Capacity</th><th className="w-36">Load</th></tr></thead>
              <tbody>
                {(d.workload ?? []).map((w: any) => (
                  <tr key={w.user?.id}>
                    <td><span className="font-medium">{w.user?.name}</span><span className="block text-[11px] text-muted">{w.user?.designation}</span></td>
                    <td className="text-[11.5px] font-mono">{(w.projects ?? []).join(", ") || "—"}</td>
                    <td className="text-right num">{w.active_tasks}</td>
                    <td className="text-right num">{w.upcoming_deadlines}</td>
                    <td className={cx("text-right num", w.overdue > 0 && "text-danger font-semibold")}>{w.overdue}</td>
                    <td className="text-right num">{w.estimated_remaining_hours}</td>
                    <td className="text-right num text-muted">{w.capacity_hours}</td>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <div className="flex-1 h-1.5 bg-surface-2"><div className={cx("h-full", (w.load_pct ?? 0) > 100 ? "bg-danger" : (w.load_pct ?? 0) > 80 ? "bg-warn" : "bg-primary")} style={{ width: `${Math.min(100, w.load_pct ?? 0)}%` }} /></div>
                        <span className="text-[11px] num w-9 text-right">{w.load_pct ?? "—"}%</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-3 py-1.5 text-[11px] text-muted border-t border-line">Workload compares estimated remaining hours with configured capacity. It is a planning aid, not a performance measure.</div>
          </Panel>

          <Panel title={has("audit.view") ? "Recent activity" : "Recent file changes"} pad={false}>
            {has("audit.view") ? (
              <ul className="divide-y divide-line">
                {(audit.data ?? []).map((a: any) => (
                  <li key={a.id} className="px-3 py-1.5 text-[12.5px] flex gap-3">
                    <span className="text-muted whitespace-nowrap w-28 shrink-0">{fmtDateTime(a.at)}</span>
                    <span className="w-36 shrink-0 truncate">{a.user || "System"}</span>
                    <span className="min-w-0 truncate" title={a.summary}><span className="font-mono text-[11px] text-muted mr-1.5">{a.action}</span>{a.summary}</span>
                  </li>
                ))}
                {audit.isLoading && <li className="p-3"><Spinner /></li>}
                {!audit.isLoading && !(audit.data ?? []).length && <li className="p-3 text-muted text-[12px]">No activity yet.</li>}
              </ul>
            ) : <RecentFiles rows={d.recent_files} projById={projById} />}
          </Panel>
          {has("audit.view") && <Panel title="Recent file changes" pad={false}><RecentFiles rows={d.recent_files} projById={projById} /></Panel>}
        </div>

        <div className="space-y-5">
          <AttendanceWidget />
          <Panel title="Upcoming deadlines (7 days)">
            <ul className="space-y-1.5">
              {(d.upcoming_deadlines ?? []).map((t: any) => (
                <li key={t.id} className="text-[12.5px]">
                  <div className="flex justify-between gap-2"><Link to={`/tasks/${t.id}`} className="hover:underline truncate">{t.title}</Link>
                    <span className={cx("num whitespace-nowrap", t.deadline === d.today ? "text-warn font-semibold" : "text-muted")}>{fmtDate(t.deadline)}</span></div>
                  <div className="text-[11px] text-muted">{projById.get(t.project_id)?.code ?? ""} · {(t.assignees ?? []).join(", ") || "Unassigned"}</div>
                </li>
              ))}
              {!(d.upcoming_deadlines ?? []).length && <li className="text-muted text-[12px]">No deadlines in the next week.</li>}
            </ul>
          </Panel>
          <Panel title="Client meetings & site visits">
            <ul className="space-y-1.5 text-[12.5px]">
              {[...(d.client_meetings ?? []).map((m: any) => ({ ...m, k: "Client" })), ...(d.site_visits ?? []).map((m: any) => ({ ...m, k: "Site" }))]
                .sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map((m) => (
                  <li key={m.id} className="flex justify-between gap-2">
                    <Link to={`/calendar?meeting=${m.id}`} className="hover:underline truncate"><Badge tone={m.k === "Site" ? "warn" : "info"}>{m.k}</Badge> {m.title}</Link>
                    <span className="text-muted whitespace-nowrap">{fmtDateTime(m.starts_at)}</span>
                  </li>
                ))}
              {!(d.client_meetings ?? []).length && !(d.site_visits ?? []).length && <li className="text-muted text-[12px]">Nothing scheduled in the next 14 days.</li>}
            </ul>
          </Panel>
          <SystemStatus />
        </div>
      </div>
    </Page>
  );
}

function RecentFiles({ rows = [], projById }: { rows?: any[]; projById: Map<number, any> }) {
  if (!rows.length) return <div className="p-3 text-muted text-[12px]">No recent file changes.</div>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((f) => (
        <li key={f.id} className="px-3 py-1.5 text-[12.5px] flex gap-3 items-center">
          <span className="text-muted whitespace-nowrap w-28 shrink-0">{fmtDateTime(f.at)}</span>
          <Badge>{f.change || "seen"}</Badge>
          <Link to={`/files?file=${f.id}`} className="hover:underline truncate">{f.name}</Link>
          {f.project_id && <span className="text-[11px] text-muted font-mono ml-auto">{projById.get(f.project_id)?.code ?? `#${f.project_id}`}</span>}
        </li>
      ))}
    </ul>
  );
}

function SystemStatus() {
  const { has } = useAuth();
  const health = useQuery({ queryKey: ["health"], queryFn: () => get<any>("/health"), refetchInterval: 120_000 });
  const roots = useQuery({ queryKey: ["dashboard", "storage-roots"], queryFn: () => get<any[]>("/storage/roots"), enabled: has("storage.manage") });
  const backups = useQuery({ queryKey: ["dashboard", "backups"], queryFn: () => get<any[]>("/backups"), enabled: has("backup.manage") });
  const last = backups.data?.[0];
  return (
    <Panel title="Storage & backup">
      <ul className="space-y-1.5 text-[12.5px]">
        <li className="flex justify-between"><span>Server</span>{health.data ? <Badge tone="ok">{health.data.status} · v{health.data.version}</Badge> : health.error ? <Badge tone="danger">Unreachable</Badge> : "…"}</li>
        {has("storage.manage") ? (roots.data ?? []).map((r) => (
          <li key={r.id} className="flex justify-between gap-2">
            <Link to="/storage" className="hover:underline truncate">{r.name}</Link>
            <span className="flex items-center gap-1.5 text-[11px] text-muted whitespace-nowrap">{r.file_count} files · scanned {fmtDateTime(r.last_scan_at)} <Status value={r.status} /></span>
          </li>
        )) : <li className="text-[11.5px] text-muted">Storage root details are visible to storage administrators.</li>}
        {has("backup.manage") ? (
          <li className="flex justify-between gap-2">
            <Link to="/backup" className="hover:underline">Last backup</Link>
            {last ? <span className="flex items-center gap-1.5 text-[11px] text-muted">{fmtDateTime(last.created_at)} · {fmtSize(last.size)} <Status value={last.status} /></span>
              : <Badge tone="danger">None yet</Badge>}
          </li>
        ) : <li className="text-[11.5px] text-muted">Backup status is visible to backup administrators.</li>}
      </ul>
    </Panel>
  );
}

// ================================================================ employee
function AttendanceWidget({ att: given }: { att?: any }) {
  const own = useQuery({ queryKey: ["dashboard", "attendance-today"], queryFn: () => get<any>("/attendance/today"), enabled: given === undefined });
  const att = given !== undefined ? given : own.data;
  const [mode, setMode] = useState("office");
  const inv = [["dashboard"], ["attendance"]];
  const checkIn = useAct(() => post("/attendance/check-in", { mode, note: "" }), { ok: "Checked in", invalidate: inv });
  const checkOut = useAct(() => post("/attendance/check-out"), { ok: "Checked out", invalidate: inv });
  return (
    <Panel title="Attendance today">
      {!att?.check_in ? (
        <div className="flex gap-2 items-center">
          <Select aria-label="Work mode" value={mode} onChange={(e) => setMode(e.target.value)} options={["office", "remote", "site"]} className="!w-28" />
          <Button variant="primary" disabled={checkIn.isPending} onClick={() => checkIn.mutate(undefined)}>Check in</Button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 text-[12.5px]">
          <div>
            <div>In <strong className="num">{fmtTime(att.check_in)}</strong>{att.check_out && <> · Out <strong className="num">{fmtTime(att.check_out)}</strong></>}</div>
            <div className="text-[11px] text-muted">{titleCase(att.mode)}</div>
          </div>
          {!att.check_out ? <Button disabled={checkOut.isPending} onClick={() => checkOut.mutate(undefined)}>Check out</Button> : <Badge tone="ok">Day closed</Badge>}
        </div>
      )}
    </Panel>
  );
}

function EmployeeDashboard() {
  const { me } = useAuth();
  const { data: d, isLoading, error } = useQuery({ queryKey: ["dashboard", "me"], queryFn: () => get<any>("/dashboard/me"), refetchInterval: 60_000 });
  const actions = useQuickTaskActions();
  if (isLoading) return <Page><Spinner /></Page>;
  if (error || !d) return <Page><ErrorBox error={error ?? "Unavailable"} /></Page>;
  const t = d.tasks ?? {};
  const todayRows = [...(t.overdue ?? []), ...(t.today ?? [])];
  const taskProps = { meId: me?.user.id, compact: false, busy: actions.busy, onStart: (x: any) => actions.start.mutate(x), onSubmit: (x: any) => actions.submit.mutate(x) };
  return (
    <Page>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
        <Stat label="Due today / overdue" value={todayRows.length} tone={(t.overdue ?? []).length ? "danger" : undefined} to="/my-tasks" />
        <Stat label="Due soon" value={(t.upcoming ?? []).length} to="/my-tasks" />
        <Stat label="Needs revision" value={(t.revision ?? []).length} tone={(t.revision ?? []).length ? "danger" : undefined} to="/my-tasks" />
        <Stat label="Waiting review" value={(t.submitted ?? []).length} to="/my-tasks" />
        <Stat label="Unread messages" value={d.unread_messages ?? 0} to="/messenger" />
        <Stat label="Hours this week" value={d.timesheet_week?.hours ?? 0} to="/timesheets" />
      </div>
      <div className="grid xl:grid-cols-[1fr_360px] gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <Panel title="Today" pad={false}><div className="p-2"><TaskTable rows={todayRows} {...taskProps} empty="Nothing due today. Check upcoming work below." /></div></Panel>
          {(t.revision ?? []).length > 0 && <Panel title="Needs revision" pad={false}><div className="p-2"><TaskTable rows={t.revision} {...taskProps} /></div></Panel>}
          <Panel title="Due soon" pad={false}><div className="p-2"><TaskTable rows={[...(t.upcoming ?? []), ...(t.no_deadline ?? [])].slice(0, 10)} {...taskProps} empty="No upcoming deadlines." /></div></Panel>
          <Panel title="Waiting review" pad={false}><div className="p-2"><TaskTable rows={t.submitted ?? []} {...taskProps} empty="Nothing waiting for review." /></div></Panel>
          {(t.to_review ?? []).length > 0 && <Panel title="To review" pad={false}><div className="p-2"><TaskTable rows={t.to_review} {...taskProps} /></div></Panel>}
          <Panel title="My projects" pad={false}>
            <table className="ds"><tbody>
              {(d.projects ?? []).map((p: any) => (
                <tr key={p.id}>
                  <td><Link to={`/projects/${p.id}`} className="hover:underline"><span className="font-mono text-[11.5px] text-muted mr-1.5">{p.code}</span>{p.name}</Link></td>
                  <td className="text-[12px]">{p.phase || "—"}</td>
                  <td className="w-40"><div className="flex items-center gap-1.5"><Progress value={p.progress} /><span className="text-[11px] num text-muted">{p.progress}%</span></div></td>
                  <td><Status value={p.status} /></td>
                </tr>
              ))}
            </tbody></table>
            {!(d.projects ?? []).length && <div className="p-3 text-muted text-[12px]">You are not on any project team yet.</div>}
          </Panel>
        </div>
        <div className="space-y-5">
          <AttendanceWidget att={d.attendance} />
          <Announcements />
          <Panel title="Upcoming meetings">
            <ul className="space-y-1.5 text-[12.5px]">
              {(d.meetings ?? []).map((m: any) => (
                <li key={m.id} className="flex justify-between gap-2">
                  <Link to={`/calendar?meeting=${m.id}`} className="hover:underline truncate">{m.title}</Link>
                  <span className="text-muted whitespace-nowrap">{fmtDateTime(m.starts_at)}</span>
                </li>
              ))}
              {!(d.meetings ?? []).length && <li className="text-muted text-[12px]">No upcoming meetings.</li>}
            </ul>
          </Panel>
          <Panel title="Incoming transfers">
            <ul className="space-y-1.5 text-[12.5px]">
              {(d.incoming_transfers ?? []).map((x: any) => (
                <li key={x.id}>
                  <div className="flex justify-between gap-2"><Link to={`/transfers/${x.id}`} className="hover:underline truncate">{x.subject || "(no subject)"}</Link>
                    {x.ack_required && !x.acknowledged ? <Badge tone="warn">Ack needed</Badge> : x.acknowledged ? <Badge tone="ok">Acknowledged</Badge> : null}</div>
                  <div className="text-[11px] text-muted">{x.from} · {titleCase(x.purpose)} · {fmtDateTime(x.sent_at)}</div>
                </li>
              ))}
              {!(d.incoming_transfers ?? []).length && <li className="text-muted text-[12px]">No incoming transfers.</li>}
            </ul>
          </Panel>
          <Panel title={`Leave balance ${new Date().getFullYear()}`}>
            <table className="ds">
              <thead><tr><th>Type</th><th className="text-right">Used</th><th className="text-right">Pending</th><th className="text-right">Left</th></tr></thead>
              <tbody>
                {(d.leave_balance ?? []).map((b: any) => (
                  <tr key={b.policy_id}><td>{b.category}</td><td className="text-right num">{b.used}</td><td className="text-right num">{b.pending}</td>
                    <td className="text-right num font-medium">{b.remaining ?? (b.entitlement ? b.entitlement - b.used : "—")}</td></tr>
                ))}
              </tbody>
            </table>
            <div className="mt-2"><Link to="/leave?new=1" className="text-[12px] underline">Request leave</Link></div>
          </Panel>
          <Panel title="Files shared with me via tasks">
            <ul className="space-y-1 text-[12.5px]">
              {(d.recent_files ?? []).map((f: any) => (
                <li key={f.id} className="flex justify-between gap-2"><Link to={`/files?file=${f.id}`} className="hover:underline truncate">{f.name}</Link><span className="text-muted">{f.revision}</span></li>
              ))}
              {!(d.recent_files ?? []).length && <li className="text-muted text-[12px]">No task files.</li>}
            </ul>
          </Panel>
        </div>
      </div>
    </Page>
  );
}

function Announcements() {
  const { data: channels = [] } = useQuery({ queryKey: ["chat-channels"], queryFn: () => get<any[]>("/chat/channels") });
  const ch = channels.find((c) => c.kind === "announcement");
  const { data } = useQuery({ queryKey: ["dashboard", "announcements", ch?.id], queryFn: () => get<any>(`/chat/channels/${ch!.id}/messages?limit=5`), enabled: !!ch });
  const msgs = [...(data?.messages ?? [])].reverse().filter((m: any) => !m.deleted);
  return (
    <Panel title="Announcements" actions={ch && <Link to={`/messenger?channel=${ch.id}`} className="text-[11px] underline">Open</Link>}>
      <ul className="space-y-2.5">
        {msgs.map((m: any) => (
          <li key={m.id} className="text-[12.5px]">
            <p className="whitespace-pre-wrap">{m.body}</p>
            <div className="text-[11px] text-muted">{m.user?.name} · {fmtDateTime(m.created_at)}</div>
          </li>
        ))}
        {!msgs.length && <li className="text-muted text-[12px]">No announcements.</li>}
      </ul>
    </Panel>
  );
}
