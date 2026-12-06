import type { ReactNode } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { get } from "../services/api";
import { ErrorBox, Page, PageHeader, Progress, Spinner, Status, Tabs, sentence, cx } from "../components/ui";
import { OriginBadge } from "./project/shared";
import { OverviewTab, type TabProps } from "./project/OverviewTab";
import { TeamTab, TasksTab, TimelineTab } from "./project/TeamTasksTimeline";
import { DrawingsTab, FilesTab, TransmittalsTab } from "./project/DocsTabs";
import { ActivityTab, CommunicationsTab, MeetingsTab, RfiTab, SiteTab } from "./project/OpsTabs";
import { BoqTab, MaterialsTab } from "./project/BoqTabs";

/**
 * Workspace sections. Each old `?tab=<key>` value is a sub-tab key, so existing links
 * (e.g. ?tab=timeline, ?tab=drawings, ?tab=meetings) still open the right group and sub-tab.
 * A group key (e.g. ?tab=documents) opens that group's first sub-tab.
 */
type Sub = { key: string; label: string; render: (p: TabProps) => ReactNode };
type Group = { key: string; label: string; subs: Sub[] };
const GROUPS: Group[] = [
  { key: "overview", label: "Overview", subs: [
    { key: "overview", label: "Summary", render: (p) => <OverviewTab {...p} /> },
    { key: "activity", label: "Activity log", render: (p) => <ActivityTab {...p} /> },
  ] },
  { key: "team", label: "Team", subs: [{ key: "team", label: "Team", render: (p) => <TeamTab {...p} /> }] },
  { key: "tasks", label: "Tasks", subs: [{ key: "tasks", label: "Tasks", render: (p) => <TasksTab {...p} /> }] },
  { key: "schedule", label: "Schedule", subs: [{ key: "timeline", label: "Timeline & milestones", render: (p) => <TimelineTab {...p} /> }] },
  { key: "documents", label: "Documents", subs: [
    { key: "drawings", label: "Drawings", render: (p) => <DrawingsTab {...p} /> },
    { key: "files", label: "Files", render: (p) => <FilesTab {...p} /> },
    { key: "transmittals", label: "Transmittals", render: (p) => <TransmittalsTab {...p} /> },
  ] },
  { key: "site_group", label: "Site", subs: [
    { key: "site", label: "Site reports", render: (p) => <SiteTab {...p} /> },
    { key: "rfis", label: "RFIs", render: (p) => <RfiTab {...p} /> },
  ] },
  { key: "operations", label: "Operations", subs: [
    { key: "materials", label: "Materials", render: (p) => <MaterialsTab {...p} /> },
    { key: "boq", label: "BOQ", render: (p) => <BoqTab {...p} /> },
  ] },
  { key: "comms", label: "Communications", subs: [
    { key: "meetings", label: "Meetings", render: (p) => <MeetingsTab {...p} /> },
    { key: "communications", label: "Client interactions", render: (p) => <CommunicationsTab {...p} /> },
  ] },
];
/** Group aliases accepted in ?tab= besides the sub-tab keys. */
const GROUP_ALIAS: Record<string, string> = { schedule: "timeline", documents: "drawings", site_group: "site", operations: "materials", comms: "meetings", milestones: "timeline", rfi: "rfis" };

function resolve(tab: string | null): { group: Group; sub: Sub } {
  const key = tab ? (GROUP_ALIAS[tab] ?? tab) : "overview";
  for (const g of GROUPS) {
    const s = g.subs.find((x) => x.key === key);
    if (s) return { group: g, sub: s };
  }
  return { group: GROUPS[0], sub: GROUPS[0].subs[0] };
}

export default function ProjectWorkspace() {
  const { id } = useParams();
  const pid = Number(id);
  const [sp, setSp] = useSearchParams();
  const { group, sub } = resolve(sp.get("tab"));
  const { data: p, isLoading, error } = useQuery({ queryKey: ["project", pid], queryFn: () => get<any>(`/projects/${pid}`) });

  if (isLoading) return <><PageHeader title="Project" crumbs={[{ label: "Projects", to: "/projects" }]} /><Page><Spinner label="Loading project…" /></Page></>;
  if (error || !p) return <><PageHeader title="Project" crumbs={[{ label: "Projects", to: "/projects" }]} /><Page><ErrorBox error={error ?? "Not found"} /></Page></>;

  const counts: Record<string, number> = p.task_counts ?? {};
  const openTasks = Object.entries(counts).filter(([k]) => !["completed", "approved", "cancelled"].includes(k)).reduce((a, [, v]) => a + v, 0);
  const groupCount = (k: string) => (k === "tasks" ? openTasks : k === "team" ? p.members?.length : undefined);
  const go = (tab: string) => setSp({ tab }, { replace: true });

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Projects", to: "/projects" }, { label: p.code }]}
        title={<span className="flex items-center gap-2 flex-wrap">{p.name} <Status value={p.status} /> <OriginBadge origin={p.data_origin} source={p.source} /></span>}
        subtitle={<span className="flex gap-x-4 gap-y-1 flex-wrap items-center">
          <span className="font-mono">{p.code}</span>
          <span>{sentence(p.project_type)}</span>
          {p.client_name && <span>Client: {p.client_name}</span>}
          {p.current_phase && <span>Phase: {p.current_phase}</span>}
          <span className="inline-flex items-center gap-2 w-44"><Progress value={p.progress} showValue label="Project progress" /></span>
          {p.my_role && <span>Your role: {sentence(p.my_role)}</span>}
        </span>}
      />
      <div className="px-6 bg-bg">
        <Tabs tabs={GROUPS.map((g) => ({ key: g.key, label: g.label, count: groupCount(g.key) }))}
          value={group.key} onChange={(k) => go(GROUPS.find((g) => g.key === k)!.subs[0].key)} />
      </div>
      {group.subs.length > 1 && (
        <div className="px-6 bg-surface/60 border-b border-line">
          <nav aria-label={`${group.label} sections`} className="flex gap-1 py-2 overflow-x-auto">
            {group.subs.map((s) => (
              <button key={s.key} type="button" aria-current={s.key === sub.key ? "page" : undefined} onClick={() => go(s.key)}
                className={cx("h-9 px-3 rounded-sm text-[13.5px] whitespace-nowrap border",
                  s.key === sub.key ? "bg-bg border-line-strong font-semibold text-ink" : "border-transparent text-muted hover:text-ink hover:bg-bg")}>
                {s.label}
              </button>
            ))}
          </nav>
        </div>
      )}
      <Page>
        <h2 className="sr-only">{group.subs.length > 1 ? `${group.label}: ${sub.label}` : group.label}</h2>
        {sub.render({ p, pid })}
      </Page>
    </>
  );
}
