import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { get, patch, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import {
  Button, Empty, ErrorBox, Field, Input, KV, Modal, Page, PageHeader, Panel, Select, Spinner, Status, Textarea, fmtDate,
  fmtDateTime, titleCase,
} from "../components/ui";
import { ClientFormModal } from "./admin/ClientForm";
import { useAct } from "./admin/shared";

const CHANNELS = ["note", "call", "email", "meeting", "site"];

export default function ClientDetail() {
  const { id } = useParams();
  const { has } = useAuth();
  const [edit, setEdit] = useState(false);
  const q = useQuery({ queryKey: ["client", id], queryFn: () => get<any>(`/clients/${id}`) });
  if (q.isLoading) return <Page><Spinner /></Page>;
  if (q.error || !q.data) return <Page><ErrorBox error={q.error ?? "Not found"} /></Page>;
  const c = q.data;
  const can = has("clients.manage");
  return (
    <>
      <PageHeader crumbs={[{ label: "Clients", to: "/clients" }, { label: c.name }]} title={c.name}
        subtitle={<span className="flex gap-2 items-center"><span className="num">{c.client_code}</span> · {titleCase(c.kind)} <Status value={c.status} /></span>}
        actions={can && <Button icon={<Pencil size={13} />} onClick={() => setEdit(true)}>Edit</Button>} />
      <Page>
        <div className="grid lg:grid-cols-2 gap-5">
          <Panel title="Client information">
            <KV items={[
              ["Contact person", c.contact_person || "—"],
              ["Email", c.email ? <a className="hover:underline" href={`mailto:${c.email}`}>{c.email}</a> : "—"],
              ["Phone", c.phone || "—"],
              ["Address", <span className="whitespace-pre-wrap">{c.address || "—"}</span>],
              ["Requirements", <span className="whitespace-pre-wrap">{c.requirements || "—"}</span>],
              ["Agreements", <span className="whitespace-pre-wrap">{c.agreements || "—"}</span>],
              ["Next follow-up", fmtDate(c.follow_up_date)],
              ["Notes", <span className="whitespace-pre-wrap">{c.notes || "—"}</span>],
            ]} />
          </Panel>
          <div className="space-y-5">
            <Panel title="Linked projects" pad={false}>
              {(c.projects ?? []).length === 0 ? <div className="p-3"><Empty>No projects linked.</Empty></div> : (
                <table className="ds"><tbody>{c.projects.map((p: any) => (
                  <tr key={p.id}><td className="num"><Link className="hover:underline" to={`/projects/${p.id}`}>{p.code}</Link></td>
                    <td>{p.name}</td><td><Status value={p.status} /></td></tr>))}</tbody></table>
              )}
            </Panel>
            {(c.meetings ?? []).length > 0 && (
              <Panel title="Client meetings" pad={false}>
                <table className="ds"><tbody>{c.meetings.map((m: any) => (
                  <tr key={m.id}><td className="num whitespace-nowrap">{fmtDateTime(m.starts_at)}</td>
                    <td><Link className="hover:underline" to={`/calendar?meeting=${m.id}`}>{m.title}</Link></td></tr>))}</tbody></table>
              </Panel>
            )}
          </div>
        </div>
        <Contacts c={c} can={can} />
        <Interactions c={c} can={can} />
      </Page>
      <ClientFormModal open={edit} onClose={() => setEdit(false)} client={c} />
    </>
  );
}

type Contact = { name: string; role: string; email: string; phone: string };

function Contacts({ c, can }: { c: any; can: boolean }) {
  const contacts: Contact[] = (c.contacts ?? []).map((x: any) => ({ name: x.name, role: x.role ?? "", email: x.email ?? "", phone: x.phone ?? "" }));
  const [edit, setEdit] = useState<{ idx: number | null; v: Contact } | null>(null);
  // the API replaces the whole contact list on PATCH
  const save = useAct((next: Contact[]) => patch(`/clients/${c.id}`, { contacts: next }), {
    ok: "Contacts saved", invalidate: [["client", String(c.id)], "clients"], onDone: () => setEdit(null),
  });
  return (
    <Panel title="Contacts" pad={false} actions={can && <Button size="sm" icon={<Plus size={13} />}
      onClick={() => setEdit({ idx: null, v: { name: "", role: "", email: "", phone: "" } })}>Add contact</Button>}>
      {contacts.length === 0 ? <div className="p-3"><Empty>No additional contacts.</Empty></div> : (
        <table className="ds">
          <thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Phone</th>{can && <th />}</tr></thead>
          <tbody>{contacts.map((x, i) => (
            <tr key={i}><td>{x.name}</td><td>{x.role || "—"}</td><td>{x.email || "—"}</td><td>{x.phone || "—"}</td>
              {can && <td className="text-right whitespace-nowrap">
                <Button size="sm" variant="ghost" aria-label={`Edit ${x.name}`} icon={<Pencil size={13} />} onClick={() => setEdit({ idx: i, v: x })} />
                <Button size="sm" variant="ghost" aria-label={`Remove ${x.name}`} icon={<Trash2 size={13} />}
                  onClick={() => confirm(`Remove contact ${x.name}?`) && save.mutate(contacts.filter((_, j) => j !== i))} />
              </td>}</tr>))}</tbody>
        </table>
      )}
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.idx == null ? "Add contact" : "Edit contact"} footer={<>
          <Button onClick={() => setEdit(null)}>Cancel</Button>
          <Button variant="primary" disabled={!edit.v.name.trim() || save.isPending} onClick={() => save.mutate(
            edit.idx == null ? [...contacts, edit.v] : contacts.map((x, j) => (j === edit.idx ? edit.v : x)))}>Save</Button></>}>
          {(["name", "role", "email", "phone"] as const).map((k) => (
            <Field key={k} label={titleCase(k)}><Input value={edit.v[k]} onChange={(e) => setEdit({ ...edit, v: { ...edit.v, [k]: e.target.value } })} /></Field>
          ))}
        </Modal>
      )}
    </Panel>
  );
}

function Interactions({ c, can }: { c: any; can: boolean }) {
  const [f, setF] = useState({ channel: "note", summary: "" });
  const add = useAct(() => post(`/clients/${c.id}/interactions`, f), {
    ok: "Interaction logged", invalidate: [["client", String(c.id)]], onDone: () => setF({ channel: "note", summary: "" }),
  });
  return (
    <Panel title="Interaction log">
      {can && (
        <div className="flex flex-wrap gap-3 items-end mb-3">
          <Field label="Channel" className="w-32"><Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} options={CHANNELS} /></Field>
          <Field label="Summary" className="flex-1 min-w-[260px]"><Textarea className="!min-h-[34px]" value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
          <Button variant="primary" disabled={!f.summary.trim() || add.isPending} onClick={() => add.mutate()}>Log</Button>
        </div>
      )}
      {(c.interactions ?? []).length === 0 ? <Empty>No interactions logged.</Empty> : (
        <ul className="divide-y divide-line border border-line">
          {c.interactions.map((i: any) => (
            <li key={i.id} className="px-3 py-2 text-[13px]">
              <div className="text-[11px] text-muted"><span className="num">{fmtDateTime(i.at)}</span> · {titleCase(i.channel)} · {i.user || "—"}</div>
              <div className="whitespace-pre-wrap">{i.summary}</div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
