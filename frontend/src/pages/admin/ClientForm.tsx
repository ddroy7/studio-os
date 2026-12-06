/** Client and consultant create/edit modals. */
import { useEffect, useState } from "react";
import { patch, post } from "../../services/api";
import { useMeta } from "../../components/pickers";
import { Button, Field, Input, Modal, Select, Textarea } from "../../components/ui";
import { useAct } from "./shared";

export const CLIENT_STATUSES = ["potential", "active", "previous", "inactive"];
const CLIENT_FIELDS = ["kind", "name", "contact_person", "email", "phone", "address", "requirements", "agreements", "follow_up_date", "notes", "status"];

export function ClientFormModal({ open, onClose, client, onSaved }: { open: boolean; onClose: () => void; client?: any; onSaved?: (id: number) => void }) {
  const [f, setF] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    const x: Record<string, string> = { kind: "individual", status: "potential" };
    CLIENT_FIELDS.forEach((k) => { if (client?.[k] != null) x[k] = String(client[k]); });
    setF(x);
  }, [open, client]);
  const set = (k: string) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const save = useAct(() => {
    const body: any = {};
    CLIENT_FIELDS.forEach((k) => { body[k] = f[k] ?? ""; });
    body.follow_up_date = f.follow_up_date || null;
    return client ? patch(`/clients/${client.id}`, body).then(() => ({ id: client.id })) : post("/clients", body);
  }, { ok: client ? "Client updated" : "Client created", invalidate: ["clients", "client"], onDone: (r: any) => { onClose(); onSaved?.(r.id); } });
  return (
    <Modal open={open} onClose={onClose} wide title={client ? `Edit ${client.name}` : "New client"} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.name?.trim() || save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Name *"><Input value={f.name ?? ""} onChange={set("name")} /></Field>
        <Field label="Type"><Select value={f.kind ?? "individual"} onChange={set("kind")} options={["individual", "organization"]} /></Field>
        <Field label="Contact person"><Input value={f.contact_person ?? ""} onChange={set("contact_person")} /></Field>
        <Field label="Status"><Select value={f.status ?? "potential"} onChange={set("status")} options={CLIENT_STATUSES} /></Field>
        <Field label="Email"><Input type="email" value={f.email ?? ""} onChange={set("email")} /></Field>
        <Field label="Phone"><Input value={f.phone ?? ""} onChange={set("phone")} /></Field>
        <Field label="Address" className="sm:col-span-2"><Textarea value={f.address ?? ""} onChange={set("address")} /></Field>
        <Field label="Requirements / brief" className="sm:col-span-2"><Textarea value={f.requirements ?? ""} onChange={set("requirements")} /></Field>
        <Field label="Agreements (restricted)"><Textarea value={f.agreements ?? ""} onChange={set("agreements")} /></Field>
        <Field label="Notes"><Textarea value={f.notes ?? ""} onChange={set("notes")} /></Field>
        <Field label="Next follow-up"><Input type="date" value={f.follow_up_date ?? ""} onChange={set("follow_up_date")} /></Field>
      </div>
    </Modal>
  );
}

const CONS_FIELDS = ["name", "kind", "category", "contact_person", "email", "phone", "address", "expertise", "notes"];

export function ConsultantFormModal({ open, onClose, consultant, onSaved }: { open: boolean; onClose: () => void; consultant?: any; onSaved?: (id: number) => void }) {
  const meta = useMeta();
  const [f, setF] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    const x: Record<string, string> = { kind: "company", category: "other" };
    CONS_FIELDS.forEach((k) => { if (consultant?.[k] != null) x[k] = String(consultant[k]); });
    setF(x);
  }, [open, consultant]);
  const set = (k: string) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const save = useAct(() => {
    const body: any = {};
    CONS_FIELDS.forEach((k) => { body[k] = f[k] ?? ""; });
    return consultant ? patch(`/consultants/${consultant.id}`, body).then(() => ({ id: consultant.id })) : post("/consultants", body);
  }, { ok: consultant ? "Saved" : "Created", invalidate: ["consultants", "consultant"], onDone: (r: any) => { onClose(); onSaved?.(r.id); } });
  return (
    <Modal open={open} onClose={onClose} wide title={consultant ? `Edit ${consultant.name}` : "New consultant / contractor"} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.name?.trim() || save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Name *"><Input value={f.name ?? ""} onChange={set("name")} /></Field>
        <Field label="Category"><Select value={f.category ?? "other"} onChange={set("category")} options={meta.data?.consultant_categories ?? ["other"]} /></Field>
        <Field label="Type"><Select value={f.kind ?? "company"} onChange={set("kind")} options={["company", "individual"]} /></Field>
        <Field label="Contact person"><Input value={f.contact_person ?? ""} onChange={set("contact_person")} /></Field>
        <Field label="Email"><Input type="email" value={f.email ?? ""} onChange={set("email")} /></Field>
        <Field label="Phone"><Input value={f.phone ?? ""} onChange={set("phone")} /></Field>
        <Field label="Address" className="sm:col-span-2"><Textarea value={f.address ?? ""} onChange={set("address")} /></Field>
        <Field label="Expertise"><Textarea value={f.expertise ?? ""} onChange={set("expertise")} /></Field>
        <Field label="Notes"><Textarea value={f.notes ?? ""} onChange={set("notes")} /></Field>
      </div>
    </Modal>
  );
}
