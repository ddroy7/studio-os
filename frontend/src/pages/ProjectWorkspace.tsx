import { useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { get } from "../services/api";
import { ErrorBox, Page, PageHeader, Progress, Spinner, Status, Tabs, titleCase } from "../components/ui";
import { OriginBadge } from "./project/shared";
import { OverviewTab } from "./project/OverviewTab";
import { TeamTab, TasksTab, TimelineTab } from "./project/TeamTasksTimeline";
import { DrawingsTab, FilesTab, TransmittalsTab } from "./project/DocsTabs";
import { ActivityTab, CommunicationsTab, MeetingsTab, RfiTab, SiteTab } from "./project/OpsTabs";
import { BoqTab, MaterialsTab } from "./project/BoqTabs";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "team", label: "Team" },
  { key: "tasks", label: "Tasks" },
  { key: "timeline", label: "Timeline" },
  { key: "files", label: "Files" },
  { key: "drawings", label: "Drawings" },
  { key: "meetings", label: "Meetings" },
  { key: "site", label: "Site reports" },
  { key: "rfis", label: "RFIs" },
  { key: "materials", label: "Materials" },
  { key: "boq", label: "BOQ" },
  { key: "transmittals", label: "Transmittals" },
  { key: "communications", label: "Communications" },
  { key: "activity", label: "Activity" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function ProjectWorkspace() {
  const { id } = useParams();
  const pid = Number(id);
  const [sp, setSp] = useSearchParams();
  const tab = (TABS.some((t) => t.key === sp.get("tab")) ? sp.get("tab") : "overview") as TabKey;
  const { data: p, isLoading, error } = useQuery({ queryKey: ["project", pid], queryFn: () => get<any>(`/projects/${pid}`) });

  if (isLoading) return <><PageHeader title="Project" crumbs={[{ label: "Projects", to: "/projects" }]} /><Page><Spinner /></Page></>;
  if (error || !p) return <><PageHeader title="Project" crumbs={[{ label: "Projects", to: "/projects" }]} /><Page><ErrorBox error={error ?? "Not found"} /></Page></>;

  const counts: Record<string, number> = p.task_counts ?? {};
  const openTasks = Object.entries(counts).filter(([k]) => !["completed", "approved", "cancelled"].includes(k)).reduce((a, [, v]) => a + v, 0);
  const props = { p, pid };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Projects", to: "/projects" }, { label: p.code }]}
        title={<span className="flex items-center gap-2 flex-wrap">{p.name} <Status value={p.status} /> <OriginBadge origin={p.data_origin} source={p.source} /></span>}
        subtitle={<span className="flex gap-3 flex-wrap items-center">
          <span className="font-mono">{p.code}</span>
          <span>{titleCase(p.project_type)}</span>
          {p.client_name && <span>{p.client_name}</span>}
          {p.current_phase && <span>Phase: {p.current_phase}</span>}
          <span className="inline-flex items-center gap-1.5 w-40"><Progress value={p.progress} /><span className="num">{p.progress}%</span></span>
          {p.my_role && <span>Your role: {titleCase(p.my_role)}</span>}
        </span>}
      />
      <div className="px-6 bg-bg">
        <Tabs tabs={TABS.map((t) => ({ ...t, count: t.key === "tasks" ? openTasks : t.key === "team" ? p.members?.length : undefined }))}
          value={tab} onChange={(k) => setSp({ tab: k }, { replace: true })} />
      </div>
      <Page>
        {tab === "overview" && <OverviewTab {...props} />}
        {tab === "team" && <TeamTab {...props} />}
        {tab === "tasks" && <TasksTab {...props} />}
        {tab === "timeline" && <TimelineTab {...props} />}
        {tab === "files" && <FilesTab {...props} />}
        {tab === "drawings" && <DrawingsTab {...props} />}
        {tab === "meetings" && <MeetingsTab {...props} />}
        {tab === "site" && <SiteTab {...props} />}
        {tab === "rfis" && <RfiTab {...props} />}
        {tab === "materials" && <MaterialsTab {...props} />}
        {tab === "boq" && <BoqTab {...props} />}
        {tab === "transmittals" && <TransmittalsTab {...props} />}
        {tab === "communications" && <CommunicationsTab {...props} />}
        {tab === "activity" && <ActivityTab {...props} />}
      </Page>
    </>
  );
}
