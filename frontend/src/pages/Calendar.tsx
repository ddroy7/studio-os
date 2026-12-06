import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { get, qs } from "../services/api";
import { Badge, Button, Checkbox, ErrorBox, Page, PageHeader, Panel, Spinner, Tabs, cx, fmtDate, fmtTime, titleCase, todayISO } from "../components/ui";
import { ProjectSelect } from "../components/pickers";
import { MeetingDetailModal, MeetingFormModal, addDays, isoDay } from "./project/shared";

const TYPES: { key: string; label: string; tone: string }[] = [
  { key: "task", label: "Task due", tone: "muted" },
  { key: "meeting", label: "Meeting", tone: "info" },
  { key: "client", label: "Client meeting", tone: "info" },
  { key: "review", label: "Review", tone: "info" },
  { key: "site_visit", label: "Site visit", tone: "warn" },
  { key: "milestone", label: "Milestone", tone: "solid" },
  { key: "submission", label: "Submission", tone: "solid" },
  { key: "project_deadline", label: "Project target", tone: "danger" },
  { key: "leave", label: "Leave", tone: "muted" },
  { key: "holiday", label: "Holiday", tone: "ok" },
];
const TONE = Object.fromEntries(TYPES.map((t) => [t.key, t.tone]));
const LABEL = Object.fromEntries(TYPES.map((t) => [t.key, t.label]));

type Ev = { type: string; id: number; title: string; date?: string; end_date?: string; start?: string; end?: string | null; status?: string; link?: string };
const evDay = (e: Ev) => e.date ?? (e.start ? isoDay(e.start) : "");

function monthGrid(month: string) {
  const first = new Date(month + "-01T00:00:00");
  const offset = (first.getDay() + 6) % 7; // Monday first
  const start = addDays(month + "-01", -offset);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export default function Calendar() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const today = todayISO();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [view, setView] = useState<"month" | "agenda">("month");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const days = useMemo(() => monthGrid(month), [month]);
  const start = days[0];
  const end = days[days.length - 1];
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["calendar", start, end, projectId],
    queryFn: () => get<Ev[]>(`/calendar${qs({ start, end, project_id: projectId })}`),
  });
  const events = data.filter((e) => !hidden.has(e.type));
  const byDay = useMemo(() => {
    const m = new Map<string, Ev[]>();
    for (const e of events) {
      const d0 = evDay(e);
      if (!d0) continue;
      const last = e.end_date && e.end_date > d0 ? e.end_date : d0;
      for (let d = d0; d <= last && d <= end; d = addDays(d, 1)) {
        if (d < start) continue;
        if (!m.has(d)) m.set(d, []);
        m.get(d)!.push(e);
      }
    }
    for (const list of m.values()) list.sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
    return m;
  }, [events, start, end]);

  const shift = (n: number) => {
    const d = new Date(month + "-01T00:00:00");
    d.setMonth(d.getMonth() + n);
    setMonth(d.toLocaleDateString("en-CA").slice(0, 7));
  };
  const open = (e: Ev) => {
    if (e.link?.startsWith("/calendar?meeting=")) setSp({ meeting: String(e.id) });
    else if (e.link) nav(e.link);
  };
  const meetingId = sp.get("meeting") ? Number(sp.get("meeting")) : null;
  const clearParam = (k: string) => { sp.delete(k); setSp(sp, { replace: true }); };
  const monthLabel = new Date(month + "-01T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const agendaDays = days.filter((d) => d.startsWith(month) && byDay.has(d));

  return (
    <>
      <PageHeader title="Calendar" subtitle="Deadlines, meetings, milestones, site visits, leave and holidays"
        actions={<Button variant="primary" icon={<Plus size={14} />} onClick={() => setSp({ new: "1" })}>New meeting</Button>} />
      <div className="px-6 bg-bg">
        <Tabs tabs={[{ key: "month", label: "Month" }, { key: "agenda", label: "Agenda" }]} value={view} onChange={setView} />
      </div>
      <Page>
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="flex items-center gap-1">
            <Button variant="ghost" aria-label="Previous month" onClick={() => shift(-1)} icon={<ChevronLeft size={15} />} />
            <h2 className="font-semibold w-40 text-center">{monthLabel}</h2>
            <Button variant="ghost" aria-label="Next month" onClick={() => shift(1)} icon={<ChevronRight size={15} />} />
            <Button size="sm" onClick={() => setMonth(today.slice(0, 7))}>Today</Button>
          </div>
          <div className="w-64"><ProjectSelect value={projectId} onChange={setProjectId} placeholder="All projects" /></div>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {TYPES.map((t) => (
            <Checkbox key={t.key} label={<Badge tone={t.tone}>{t.label}</Badge>} checked={!hidden.has(t.key)}
              onChange={(v) => { const h = new Set(hidden); v ? h.delete(t.key) : h.add(t.key); setHidden(h); }} />
          ))}
        </div>
        <ErrorBox error={error} />
        {isLoading && <Spinner />}
        {view === "month" ? (
          <div className="border border-line">
            <div className="grid grid-cols-7 border-b border-line bg-surface">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="label-caps px-2 py-1">{d}</div>)}
            </div>
            <div className="grid grid-cols-7">
              {days.map((d, i) => {
                const list = byDay.get(d) ?? [];
                const inMonth = d.startsWith(month);
                const holiday = list.some((e) => e.type === "holiday");
                return (
                  <div key={d} className={cx("min-h-[104px] p-1 border-line", i % 7 !== 6 && "border-r", i < 35 && "border-b",
                    !inMonth && "bg-surface/60", holiday && "bg-surface")}>
                    <div className={cx("text-[11px] num mb-0.5 flex justify-between", !inMonth && "text-muted")}>
                      <span className={cx(d === today && "bg-primary text-on-primary px-1")}>{Number(d.slice(8))}</span>
                    </div>
                    <ul className="space-y-0.5">
                      {list.slice(0, 4).map((e) => (
                        <li key={`${e.type}${e.id}`}>
                          <button onClick={() => open(e)} title={`${LABEL[e.type] ?? titleCase(e.type)}: ${e.title}`}
                            className={cx("w-full text-left text-[11px] leading-tight px-1 py-0.5 border-l-2 truncate hover:bg-surface-2",
                              TONE[e.type] === "danger" ? "border-danger" : TONE[e.type] === "warn" ? "border-warn" : TONE[e.type] === "info" ? "border-info"
                                : TONE[e.type] === "ok" ? "border-ok" : TONE[e.type] === "solid" ? "border-ink font-semibold" : "border-line-strong",
                              e.type === "task" && ["approved", "completed"].includes(e.status ?? "") && "line-through text-muted")}>
                            {e.start && <span className="text-muted num mr-1">{fmtTime(e.start)}</span>}{e.title}
                          </button>
                        </li>
                      ))}
                      {list.length > 4 && (
                        <li><button className="text-[10.5px] text-muted px-1 hover:underline" onClick={() => setView("agenda")}>+{list.length - 4} more</button></li>
                      )}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <Panel title={`Agenda · ${monthLabel}`} pad={false}>
            {agendaDays.length ? (
              <table className="ds">
                <tbody>
                  {agendaDays.map((d) => (byDay.get(d) ?? []).map((e, j) => (
                    <tr key={`${d}${e.type}${e.id}`} className={e.link ? "cursor-pointer" : ""} onClick={() => open(e)}>
                      <td className={cx("w-32 whitespace-nowrap", j > 0 && "text-transparent", d === today && "font-semibold")}>{fmtDate(d)}</td>
                      <td className="w-16 num text-muted">{e.start ? fmtTime(e.start) : ""}</td>
                      <td className="w-36"><Badge tone={TONE[e.type]}>{LABEL[e.type] ?? titleCase(e.type)}</Badge></td>
                      <td>{e.title}{e.end_date && e.end_date !== e.date && <span className="text-muted"> (until {fmtDate(e.end_date)})</span>}</td>
                      <td className="w-32">{e.status && <span className="text-[11px] text-muted">{titleCase(e.status)}</span>}</td>
                    </tr>
                  )))}
                </tbody>
              </table>
            ) : <div className="p-4 text-muted text-[12px]">Nothing scheduled this month.</div>}
          </Panel>
        )}
      </Page>
      <MeetingFormModal open={sp.get("new") === "1"} onClose={() => clearParam("new")} projectId={projectId}
        onCreated={(m) => setSp({ meeting: String(m.id) })} />
      <MeetingDetailModal meetingId={meetingId} onClose={() => clearParam("meeting")} />
    </>
  );
}
