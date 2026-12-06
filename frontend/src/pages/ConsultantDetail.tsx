import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Pencil } from "lucide-react";
import { get, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Button, Empty, ErrorBox, Field, KV, Page, PageHeader, Panel, Select, Spinner, Textarea, fmtDateTime, titleCase } from "../components/ui";
import { ConsultantFormModal } from "./admin/ClientForm";
import { useAct } from "./admin/shared";

export default function ConsultantDetail() {
  const { id } = useParams();
  const { has } = useAuth();
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ channel: "note", summary: "" });
  const q = useQuery({ queryKey: ["consultant", id], queryFn: () => get<any>(`/consultants/${id}`) });
  const add = useAct(() => post(`/consultants/${id}/interactions`, f), {
    ok: "Note logged", invalidate: [["consultant", id]], onDone: () => setF({ channel: "note", summary: "" }),
  });
  if (q.isLoading) return <Page><Spinner /></Page>;
  if (q.error || !q.data) return <Page><ErrorBox error={q.error ?? "Not found"} /></Page>;
  const c = q.data;
  return (
    <>
      <PageHeader crumbs={[{ label: "Consultants and Contractors", to: "/consultants" }, { label: c.name }]} title={c.name}
        subtitle={`${titleCase(c.category)} · ${titleCase(c.kind)}`}
        actions={has("consultants.manage") && <Button icon={<Pencil size={13} />} onClick={() => setEdit(true)}>Edit</Button>} />
      <Page>
        <div className="grid lg:grid-cols-2 gap-5">
          <Panel title="Details">
            <KV items={[
              ["Contact person", c.contact_person || "—"],
              ["Email", c.email ? <a className="hover:underline" href={`mailto:${c.email}`}>{c.email}</a> : "—"],
              ["Phone", c.phone || "—"],
              ["Address", <span className="whitespace-pre-wrap">{c.address || "—"}</span>],
              ["Expertise", <span className="whitespace-pre-wrap">{c.expertise || "—"}</span>],
              ["Notes", <span className="whitespace-pre-wrap">{c.notes || "—"}</span>],
            ]} />
          </Panel>
          <Panel title="Linked projects" pad={false}>
            {(c.projects ?? []).length === 0 ? <div className="p-3"><Empty>No visible linked projects.</Empty></div> : (
              <table className="ds"><thead><tr><th>Code</th><th>Project</th><th>Role</th></tr></thead>
                <tbody>{c.projects.map((p: any) => (
                  <tr key={p.id}><td className="num"><Link className="hover:underline" to={`/projects/${p.id}`}>{p.code}</Link></td>
                    <td>{p.name}</td><td>{p.role ? titleCase(p.role) : "—"}</td></tr>))}</tbody></table>
            )}
          </Panel>
        </div>
        <Panel title="Coordination log">
          <div className="flex flex-wrap gap-3 items-end mb-3">
            <Field label="Channel" className="w-32"><Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} options={["note", "call", "email", "meeting", "site"]} /></Field>
            <Field label="Summary" className="flex-1 min-w-[260px]"><Textarea className="!min-h-[34px]" value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
            <Button variant="primary" disabled={!f.summary.trim() || add.isPending} onClick={() => add.mutate()}>Log</Button>
          </div>
          {(c.interactions ?? []).length === 0 ? <Empty>No entries.</Empty> : (
            <ul className="divide-y divide-line border border-line">
              {c.interactions.map((i: any) => (
                <li key={i.id} className="px-3 py-2 text-[13px]">
                  <div className="text-[12px] text-muted"><span className="num">{fmtDateTime(i.at)}</span> · {titleCase(i.channel)} · {i.user || "—"}</div>
                  <div className="whitespace-pre-wrap">{i.summary}</div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </Page>
      <ConsultantFormModal open={edit} onClose={() => setEdit(false)} consultant={c} />
    </>
  );
}
