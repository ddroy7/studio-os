import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Download, Play } from "lucide-react";
import { download, get, qs } from "../services/api";
import { ProjectSelect } from "../components/pickers";
import { Button, Empty, ErrorBox, Field, Input, Page, PageHeader, Panel, Spinner, cx } from "../components/ui";

export default function Reports() {
  const list = useQuery({ queryKey: ["reports"], queryFn: () => get<{ key: string; title: string }[]>("/reports") });
  const [key, setKey] = useState<string | null>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [runId, setRunId] = useState(0);
  const params = { start, end, project_id: projectId };
  const run = useQuery({
    queryKey: ["report", key, runId],
    queryFn: () => get<{ title: string; columns: string[]; rows: any[][] }>(`/reports/${key}${qs({ ...params, fmt: "json" })}`),
    enabled: !!key && runId > 0,
  });
  const reports = list.data ?? [];
  const current = reports.find((r) => r.key === key);
  const pick = (k: string) => { setKey(k); setRunId((x) => x + 1); };
  const exp = (fmt: string) => key && download(`/reports/${key}${qs({ ...params, fmt })}`);
  return (
    <>
      <PageHeader title="Reports" subtitle="Built from live records and filtered by your permissions" />
      <Page><div className="grid md:grid-cols-[240px_1fr] gap-5 items-start">
        <Panel title="Available reports" pad={false}>
          {list.isLoading ? <div className="p-3"><Spinner /></div> : (
            <ul>{reports.map((r) => (
              <li key={r.key}><button onClick={() => pick(r.key)}
                className={cx("w-full text-left px-3 py-1.5 text-[13px] border-l-2 hover:bg-surface", key === r.key ? "border-primary font-semibold bg-surface" : "border-transparent")}>
                {r.title}</button></li>))}</ul>
          )}
        </Panel>
        <div className="space-y-4 min-w-0">
          <Panel title="Parameters">
            <div className="flex flex-wrap gap-3 items-end">
              <Field label="From" hint="Default: 30 days ago"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
              <Field label="To" hint="Default: 30 days ahead"><Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
              <Field label="Project" className="w-64" hint="Optional"><ProjectSelect value={projectId} onChange={setProjectId} placeholder="All visible projects" /></Field>
              <Button variant="primary" icon={<Play size={13} />} disabled={!key} onClick={() => setRunId((x) => x + 1)}>Run</Button>
              <div className="flex gap-1">
                {["csv", "xlsx", "pdf"].map((f) => <Button key={f} disabled={!key} icon={<Download size={13} />} onClick={() => exp(f)}>{f.toUpperCase()}</Button>)}
              </div>
            </div>
          </Panel>
          {!key ? <Empty>Select a report on the left.</Empty> : (
            <Panel title={run.data?.title ?? current?.title} pad={false}>
              <ErrorBox error={run.error} />
              {run.isFetching ? <div className="p-3"><Spinner /></div> : run.data && (
                run.data.rows.length === 0 ? <div className="p-3"><Empty>No rows for these parameters.</Empty></div> : (
                  <div className="overflow-x-auto">
                    <table className="ds">
                      <thead><tr>{run.data.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                      <tbody>{run.data.rows.slice(0, 500).map((r, i) => (
                        <tr key={i}>{r.map((v, j) => <td key={j} className={typeof v === "number" ? "num text-right" : ""}>{v == null || v === "" ? "—" : String(v)}</td>)}</tr>
                      ))}</tbody>
                    </table>
                    <div className="p-2 text-[12px] text-muted num">{run.data.rows.length} rows{run.data.rows.length > 500 && " (preview shows the first 500; export for all)"}</div>
                  </div>
                )
              )}
            </Panel>
          )}
        </div>
      </div></Page>
    </>
  );
}
