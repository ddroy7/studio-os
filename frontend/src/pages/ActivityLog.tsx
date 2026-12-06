import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { get, qs } from "../services/api";
import { UserSelect } from "../components/pickers";
import { Button, Empty, ErrorBox, Field, Input, Page, PageHeader, Select, Spinner, fmtDateTime } from "../components/ui";

const PAGE = 50;
const ENTITY_LINK: Record<string, (id: number) => string> = {
  employee: (id) => `/employees/${id}`, client: (id) => `/clients/${id}`, consultant: (id) => `/consultants/${id}`,
  project: (id) => `/projects/${id}`, task: (id) => `/tasks/${id}`, transmittal: (id) => `/transmittals/${id}`,
  transfer: (id) => `/transfers/${id}`,
};

export default function ActivityLog() {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const [userId, setUserId] = useState<number | null>(null);
  const [entity, setEntity] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(500);
  const [page, setPage] = useState(0);
  useEffect(() => { const t = setTimeout(() => setQ(text), 350); return () => clearTimeout(t); }, [text]);
  const res = useQuery({
    queryKey: ["audit", q, action, userId, limit],
    queryFn: () => get<any[]>(`/audit${qs({ q, action, user_id: userId, limit })}`),
  });
  const all = res.data ?? [];
  const entities = useMemo(() => [...new Set(all.map((a) => a.entity_type).filter(Boolean))].sort(), [all]);
  const actions = useMemo(() => [...new Set(all.map((a) => String(a.action).split(".")[0]))].sort(), [all]);
  // entity and date range are filtered locally (the API supports q / action / user only)
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  const rows = all.filter((a) => (!entity || a.entity_type === entity)
    && (!from || day(a.at) >= from) && (!to || day(a.at) <= to));
  useEffect(() => setPage(0), [q, action, userId, entity, from, to, limit]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);
  return (
    <>
      <PageHeader title="Activity log" subtitle="Audit trail of significant actions. Read-only." />
      <Page>
        <div className="flex flex-wrap gap-3 items-end">
          <Field label="Search summary" className="w-56"><Input value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <Field label="Action" className="w-40"><Select value={action} onChange={(e) => setAction(e.target.value)} placeholder="All"
            options={[...new Set([...actions, ...(action ? [action] : [])])].map((a) => ({ value: a, label: a }))} /></Field>
          <Field label="User" className="w-52"><UserSelect value={userId} onChange={setUserId} placeholder="Anyone" /></Field>
          <Field label="Entity" className="w-40"><Select value={entity} onChange={(e) => setEntity(e.target.value)} placeholder="All"
            options={entities.map((a) => ({ value: a, label: a }))} /></Field>
          <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label="Fetch" className="w-28"><Select value={String(limit)} onChange={(e) => setLimit(Number(e.target.value))}
            options={[200, 500, 1000].map((n) => ({ value: n, label: `Last ${n}` }))} /></Field>
        </div>
        <ErrorBox error={res.error} />
        {res.isLoading ? <Spinner /> : rows.length === 0 ? <Empty>No matching activity.</Empty> : (
          <>
            <div className="overflow-x-auto border border-line">
              <table className="ds">
                <thead><tr><th>When</th><th>User</th><th>Action</th><th>Entity</th><th>Summary</th><th>IP</th></tr></thead>
                <tbody>{shown.map((a) => {
                  const link = a.entity_id && ENTITY_LINK[a.entity_type]?.(a.entity_id);
                  return (
                    <tr key={a.id}>
                      <td className="num whitespace-nowrap">{fmtDateTime(a.at)}</td>
                      <td className="whitespace-nowrap">{a.user || <span className="text-muted">system</span>}</td>
                      <td className="whitespace-nowrap"><code className="text-[12px]">{a.action}</code></td>
                      <td className="whitespace-nowrap">{a.entity_type ? (link ? <Link className="hover:underline" to={link}>{a.entity_type} #{a.entity_id}</Link>
                        : `${a.entity_type}${a.entity_id ? ` #${a.entity_id}` : ""}`) : "—"}</td>
                      <td className="max-w-[520px] break-words">{a.summary}</td>
                      <td className="num text-muted">{a.ip || "—"}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
            <div className="flex items-center gap-2 text-[12px]">
              <Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Prev</Button>
              <span className="num">Page {page + 1} of {pages} · {rows.length} entries</span>
              <Button size="sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next ›</Button>
              {all.length >= limit && <span className="text-muted">Showing the most recent {limit}; narrow the filters or fetch more for older entries.</span>}
            </div>
          </>
        )}
      </Page>
    </>
  );
}
