import { useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle, CalendarDays, CalendarRange, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Clock, Flag, Handshake,
  HardHat, List, ListTodo, Plane, Plus, Send, Star, Target, Users,
} from "lucide-react";
import { get, qs } from "../services/api";
import {
  Badge, Button, Checkbox, ErrorBox, IconButton, Modal, Page, PageHeader, Panel, Segmented, Spinner, Status, cx, fmtDate, fmtTime,
  sentence, todayISO,
} from "../components/ui";
import { ProjectSelect } from "../components/pickers";
import { MeetingDetailModal, MeetingFormModal, addDays, isoDay } from "./project/shared";

/**
 * Event types are told apart by icon + text label (monochrome). Colour is used only for task status:
 * red = overdue, amber = submitted / waiting review, green = approved / completed.
 */
const TYPES: { key: string; label: string; icon: typeof ListTodo; strong?: boolean }[] = [
  { key: "task", label: "Task due", icon: ListTodo },
  { key: "meeting", label: "Meeting", icon: Users },
  { key: "client", label: "Client meeting", icon: Handshake },
  { key: "review", label: "Review", icon: ClipboardCheck },
  { key: "site_visit", label: "Site visit", icon: HardHat },
  { key: "milestone", label: "Milestone", icon: Flag, strong: true },
  { key: "submission", label: "Submission", icon: Send, strong: true },
  { key: "project_deadline", label: "Project target", icon: Target, strong: true },
  { key: "leave", label: "Leave", icon: Plane },
  { key: "holiday", label: "Holiday", icon: Star },
];
const TYPE = Object.fromEntries(TYPES.map((t) => [t.key, t]));
const typeLabel = (k: string) => TYPE[k]?.label ?? sentence(k);
const OPEN_TASK = ["todo", "in_progress", "blocked", "submitted", "revision_required"];

type Ev = { type: string; id: number; title: string; date?: string; end_date?: string; start?: string; end?: string | null; status?: string; link?: string };
type View = "month" | "week" | "agenda";
const evDay = (e: Ev) => e.date ?? (e.start ? isoDay(e.start) : "");
const evKey = (e: Ev) => `${e.type}-${e.id}`;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const VIEW_KEY = "studioos.calendar.view";

/** Task status state for an event (drives icon + colour + text, never colour alone). */
function taskState(e: Ev, today: string): { tone?: "danger" | "warn" | "ok"; label?: string } {
  if (e.type !== "task") return {};
  if (["approved", "completed"].includes(e.status ?? "")) return { tone: "ok", label: sentence(e.status) };
  if (OPEN_TASK.includes(e.status ?? "") && evDay(e) < today) return { tone: "danger", label: "Overdue" };
  if (e.status === "submitted") return { tone: "warn", label: "Waiting review" };
  if (e.status === "revision_required" || e.status === "blocked") return { tone: "danger", label: sentence(e.status) };
  return {};
}

function EvIcon({ e, today, size = 13 }: { e: Ev; today: string; size?: number }) {
  const st = taskState(e, today);
  const I = st.tone === "danger" ? AlertTriangle : st.tone === "ok" ? CheckCircle2 : st.tone === "warn" ? Clock : TYPE[e.type]?.icon ?? ListTodo;
  return <I size={size} aria-hidden className={cx("shrink-0", st.tone === "danger" ? "text-danger" : st.tone === "warn" ? "text-warn" : st.tone === "ok" ? "text-ok" : "text-muted")} />;
}

const mondayOf = (iso: string) => {
  const d = new Date(iso + "T00:00:00");
  return addDays(iso, -((d.getDay() + 6) % 7));
};
function monthGrid(month: string) {
  const start = mondayOf(month + "-01");
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}
const shiftMonth = (iso: string, n: number) => {
  const d = new Date(iso.slice(0, 7) + "-01T00:00:00");
  d.setMonth(d.getMonth() + n);
  return d.toLocaleDateString("en-CA");
};
const dayLabel = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso + "T00:00:00").toLocaleDateString("en-GB", opts);

function readView(): View {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (v === "month" || v === "week" || v === "agenda") return v;
  } catch { /* storage unavailable */ }
  return "month";
}

export default function Calendar() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const today = todayISO();
  const [cursor, setCursor] = useState(today);
  const [view, setViewState] = useState<View>(readView);
  const setView = (v: View) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ } };
  const [projectId, setProjectId] = useState<number | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [info, setInfo] = useState<Ev | null>(null);
  const [dayOpen, setDayOpen] = useState<string | null>(null);

  const month = cursor.slice(0, 7);
  const days = useMemo(() => (view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(mondayOf(cursor), i)) : monthGrid(month)),
    [view, cursor, month]);
  const start = days[0];
  const end = days[days.length - 1];
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["calendar", start, end, projectId],
    queryFn: () => get<Ev[]>(`/calendar${qs({ start, end, project_id: projectId })}`),
  });
  const events = useMemo(() => data.filter((e) => !hidden.has(e.type)), [data, hidden]);
  const byDay = useMemo(() => {
    const m = new Map<string, Ev[]>();
    for (const e of events) {
      const d0 = evDay(e);
      if (!d0) continue;
      const last = e.end_date && e.end_date > d0 ? e.end_date : d0;
      for (let d = d0 < start ? start : d0; d <= last && d <= end; d = addDays(d, 1)) {
        if (!m.has(d)) m.set(d, []);
        m.get(d)!.push(e);
      }
    }
    // all-day items first, then timed items by start time
    for (const list of m.values()) list.sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
    return m;
  }, [events, start, end]);

  const shift = (n: number) => setCursor(view === "week" ? addDays(cursor, 7 * n) : shiftMonth(cursor, n));
  const open = (e: Ev) => {
    setDayOpen(null);
    if (e.link?.startsWith("/calendar?meeting=")) setSp({ meeting: String(e.id) });
    else if (e.link) nav(e.link);
    else setInfo(e); // leave and holidays have no page of their own
  };
  const meetingId = sp.get("meeting") ? Number(sp.get("meeting")) : null;
  const clearParam = (k: string) => { sp.delete(k); setSp(sp, { replace: true }); };

  const unit = view === "week" ? "week" : "month";
  const rangeLabel = view === "week"
    ? `${dayLabel(start, { day: "numeric", month: "short" })} – ${dayLabel(end, { day: "numeric", month: "short", year: "numeric" })}`
    : dayLabel(month + "-01", { month: "long", year: "numeric" });
  const inRange = view === "week" ? today >= start && today <= end : today.startsWith(month);

  return (
    <>
      <PageHeader title="Calendar" subtitle="Deadlines, meetings, milestones, site visits, leave and holidays"
        actions={<Button variant="primary" icon={<Plus size={15} aria-hidden />} onClick={() => setSp({ new: "1" })}>New meeting</Button>} />
      <Page>
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center">
              <IconButton label={`Previous ${unit}`} onClick={() => shift(-1)}><ChevronLeft size={17} /></IconButton>
              <IconButton label={`Next ${unit}`} onClick={() => shift(1)}><ChevronRight size={17} /></IconButton>
            </div>
            <Button onClick={() => setCursor(today)} disabled={inRange} aria-label="Go to today">Today</Button>
            <h2 className="t-section ml-2 min-w-[180px]" aria-live="polite">{rangeLabel}</h2>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <Segmented ariaLabel="Calendar view" value={view} onChange={setView} options={[
              { key: "month", label: "Month", icon: <CalendarDays size={14} aria-hidden /> },
              { key: "week", label: "Week", icon: <CalendarRange size={14} aria-hidden /> },
              { key: "agenda", label: "Agenda", icon: <List size={14} aria-hidden /> },
            ]} />
            <div className="w-64"><ProjectSelect value={projectId} onChange={setProjectId} placeholder="All projects" /></div>
          </div>
        </div>

        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <legend className="sr-only">Show event types</legend>
          {TYPES.map((t) => (
            <Checkbox key={t.key} checked={!hidden.has(t.key)}
              label={<span className="inline-flex items-center gap-1.5 t-small"><t.icon size={13} aria-hidden className="text-muted" />{t.label}</span>}
              onChange={(v) => { const h = new Set(hidden); v ? h.delete(t.key) : h.add(t.key); setHidden(h); }} />
          ))}
          <span className="t-small text-muted inline-flex items-center gap-3 ml-auto">
            <span className="inline-flex items-center gap-1"><AlertTriangle size={12} className="text-danger" aria-hidden />Overdue</span>
            <span className="inline-flex items-center gap-1"><Clock size={12} className="text-warn" aria-hidden />Waiting review</span>
            <span className="inline-flex items-center gap-1"><CheckCircle2 size={12} className="text-ok" aria-hidden />Done</span>
          </span>
        </fieldset>

        <ErrorBox error={error} />
        {isLoading && <Spinner />}
        {view === "month" && <MonthView days={days} month={month} today={today} byDay={byDay} onOpen={open} onMore={setDayOpen} />}
        {view === "week" && <WeekView days={days} today={today} byDay={byDay} onOpen={open} />}
        {view === "agenda" && <AgendaView days={days.filter((d) => d.startsWith(month))} today={today} byDay={byDay} onOpen={open}
          title={`Agenda · ${rangeLabel}`} />}
      </Page>

      <MeetingFormModal open={sp.get("new") === "1"} onClose={() => clearParam("new")} projectId={projectId}
        onCreated={(m) => setSp({ meeting: String(m.id) })} />
      <MeetingDetailModal meetingId={meetingId} onClose={() => clearParam("meeting")} />
      <Modal open={!!dayOpen} onClose={() => setDayOpen(null)} title={dayOpen ? dayLabel(dayOpen, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : ""}>
        <ul className="space-y-1">
          {(dayOpen ? byDay.get(dayOpen) ?? [] : []).map((e) => <li key={evKey(e)}><EventChip e={e} today={today} onOpen={open} detailed /></li>)}
        </ul>
      </Modal>
      <Modal open={!!info} onClose={() => setInfo(null)} title={info?.title ?? ""}>
        {info && (
          <dl className="grid grid-cols-[110px_1fr] gap-x-4 gap-y-2 text-[14px]">
            <dt className="text-muted">Type</dt>
            <dd className="inline-flex items-center gap-1.5"><EvIcon e={info} today={today} size={14} />{typeLabel(info.type)}</dd>
            <dt className="text-muted">{info.end_date && info.end_date !== info.date ? "Dates" : "Date"}</dt>
            <dd className="num">{fmtDate(info.date)}{info.end_date && info.end_date !== info.date && <> – {fmtDate(info.end_date)}</>}</dd>
          </dl>
        )}
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------- event chip
function EventChip({ e, today, onOpen, detailed, showType }: { e: Ev; today: string; onOpen: (e: Ev) => void; detailed?: boolean; showType?: boolean }) {
  const st = taskState(e, today);
  const strong = TYPE[e.type]?.strong;
  const label = `${typeLabel(e.type)}${st.label ? ` (${st.label.toLowerCase()})` : ""}: ${e.title}${e.start ? `, ${fmtTime(e.start)}` : ""}`;
  return (
    <button type="button" onClick={() => onOpen(e)} title={label} aria-label={label}
      className={cx("w-full text-left flex items-start gap-1.5 rounded-sm border-l-2 hover:bg-surface-2 focus-visible:bg-surface-2",
        detailed ? "px-2 py-1.5 text-[13.5px]" : "px-1.5 py-0.5 text-[12.5px] leading-snug",
        st.tone === "danger" ? "border-danger bg-danger-bg/60" : st.tone === "warn" ? "border-warn" : strong ? "border-ink" : "border-line-strong",
        e.type === "holiday" && "bg-surface")}>
      <span className="mt-[3px]"><EvIcon e={e} today={today} size={detailed ? 14 : 12} /></span>
      <span className="min-w-0 flex-1">
        {(showType || detailed) && <span className="block text-[12px] text-muted leading-tight">{typeLabel(e.type)}{st.label ? ` · ${st.label}` : ""}</span>}
        <span className={cx("block break-words", !detailed && !showType && "line-clamp-2", strong && "font-semibold",
          st.tone === "ok" && "line-through text-muted", st.tone === "danger" && "text-danger font-medium")}>
          {e.start && <span className="text-muted num mr-1 font-normal">{fmtTime(e.start)}</span>}{e.title}
        </span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- month
function MonthView({ days, month, today, byDay, onOpen, onMore }: {
  days: string[]; month: string; today: string; byDay: Map<string, Ev[]>; onOpen: (e: Ev) => void; onMore: (d: string) => void;
}) {
  const MAX = 3;
  return (
    <div className="border border-line rounded-sm overflow-hidden">
      <div className="grid grid-cols-7 border-b border-line bg-surface" aria-hidden>
        {WEEKDAYS.map((d) => <div key={d} className="px-2 py-2 text-[12.5px] font-semibold text-muted">{d}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d, i) => {
          const list = byDay.get(d) ?? [];
          const inMonth = d.startsWith(month);
          const isToday = d === today;
          return (
            <div key={d} className={cx("min-h-[112px] p-1.5 border-line min-w-0", i % 7 !== 6 && "border-r", i < 35 && "border-b",
                !inMonth && "bg-surface/60", isToday && "ring-2 ring-inset ring-ink")}>
              <div className="flex items-center justify-between mb-1">
                <span className={cx("text-[12.5px] num inline-flex items-center justify-center h-6 min-w-6 px-1 rounded-full",
                  isToday ? "bg-primary text-on-primary font-semibold" : !inMonth ? "text-muted" : "font-medium")}>
                  <span aria-hidden>{Number(d.slice(8))}</span><span className="sr-only">{dayLabel(d, { weekday: "long", day: "numeric", month: "long" })}{isToday ? ", today" : ""}</span>
                </span>
                {isToday && <span className="text-[12px] font-semibold" aria-hidden>Today</span>}
              </div>
              <ul className="space-y-0.5">
                {list.slice(0, MAX).map((e) => <li key={evKey(e)}><EventChip e={e} today={today} onOpen={onOpen} /></li>)}
                {list.length > MAX && (
                  <li><button type="button" className="text-[12px] text-muted px-1.5 hover:underline hover:text-ink" onClick={() => onMore(d)}>
                    +{list.length - MAX} more</button></li>
                )}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- week
function WeekView({ days, today, byDay, onOpen }: { days: string[]; today: string; byDay: Map<string, Ev[]>; onOpen: (e: Ev) => void }) {
  return (
    <div className="border border-line rounded-sm overflow-x-auto">
      <div className="grid grid-cols-7 min-w-[840px]">
        {days.map((d, i) => {
          const list = byDay.get(d) ?? [];
          const isToday = d === today;
          const allDay = list.filter((e) => !e.start);
          const timed = list.filter((e) => e.start);
          return (
            <section key={d} aria-label={`${dayLabel(d, { weekday: "long", day: "numeric", month: "long" })}${isToday ? ", today" : ""}`}
              className={cx("min-w-0 min-h-[420px] flex flex-col", i < 6 && "border-r border-line", isToday && "bg-surface")}>
              <header className={cx("px-2 py-2 border-b", isToday ? "border-ink border-b-2" : "border-line")}>
                <div className="text-[12.5px] text-muted">{WEEKDAYS[i]}{isToday && <span className="ml-1.5 font-semibold text-ink">· Today</span>}</div>
                <div className={cx("text-[18px] num", isToday ? "font-semibold" : "font-medium")}>{dayLabel(d, { day: "numeric", month: "short" })}</div>
              </header>
              <div className="p-1.5 space-y-2 flex-1">
                {allDay.length > 0 && <ul className="space-y-1">{allDay.map((e) => <li key={evKey(e)}><EventChip e={e} today={today} onOpen={onOpen} showType /></li>)}</ul>}
                {allDay.length > 0 && timed.length > 0 && <hr className="border-line" />}
                {timed.length > 0 && <ul className="space-y-1">{timed.map((e) => <li key={evKey(e)}><EventChip e={e} today={today} onOpen={onOpen} showType /></li>)}</ul>}
                {!list.length && <p className="t-small text-muted px-1">No events</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- agenda
function AgendaView({ days, today, byDay, onOpen, title }: {
  days: string[]; today: string; byDay: Map<string, Ev[]>; onOpen: (e: Ev) => void; title: ReactNode;
}) {
  const withEvents = days.filter((d) => byDay.has(d));
  return (
    <Panel title={title} pad={false}>
      {withEvents.length ? (
        <ol className="divide-y divide-line">
          {withEvents.map((d) => (
            <li key={d} className={cx("grid grid-cols-[150px_minmax(0,1fr)] gap-4 px-4 py-3", d === today && "bg-surface")}>
              <div>
                <div className={cx("font-medium", d === today && "font-semibold")}>{dayLabel(d, { weekday: "short", day: "numeric", month: "short" })}</div>
                {d === today && <Badge tone="solid" icon={false}>Today</Badge>}
              </div>
              <ul className="space-y-1 min-w-0">
                {(byDay.get(d) ?? []).map((e) => <AgendaRow key={evKey(e)} e={e} today={today} onOpen={onOpen} />)}
              </ul>
            </li>
          ))}
        </ol>
      ) : <div className="p-4 text-muted t-small">Nothing scheduled this month.</div>}
    </Panel>
  );
}

function AgendaRow({ e, today, onOpen }: { e: Ev; today: string; onOpen: (e: Ev) => void }) {
  const st = taskState(e, today);
  return (
    <li>
      <button type="button" onClick={() => onOpen(e)}
        className="w-full text-left grid grid-cols-[56px_150px_minmax(0,1fr)_auto] items-center gap-3 px-2 py-1.5 rounded-sm hover:bg-surface-2 text-[13.5px]">
        <span className="num text-muted">{e.start ? fmtTime(e.start) : "All day"}</span>
        <span className="inline-flex items-center gap-1.5 text-muted t-small min-w-0"><EvIcon e={{ ...e, type: e.type, status: undefined }} today={today} />
          <span className="truncate">{typeLabel(e.type)}</span></span>
        <span className={cx("min-w-0 truncate", TYPE[e.type]?.strong && "font-semibold", st.tone === "ok" && "line-through text-muted")}>
          {e.title}{e.end_date && e.end_date !== e.date && <span className="text-muted font-normal"> (until {fmtDate(e.end_date)})</span>}
        </span>
        <span className="justify-self-end">
          {st.label === "Overdue" ? <Badge tone="danger">Overdue</Badge> : e.status ? <Status value={e.status} /> : null}
        </span>
      </button>
    </li>
  );
}
