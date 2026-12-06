/** Client and consultant create/edit modals. */
import { useEffect, useState } from "react";
import { patch, post } from "../../services/api";
import { useMeta } from "../../components/pickers";
import { Button, Field, Input, Modal, Select, Textarea } from "../../components/ui";
import { FormSection, focusFirstInvalid, looksLikeEmail, useAct } from "./shared";

export const CLIENT_STATUSES = ["potential", "active", "previous", "inactive"];
const CLIENT_FIELDS = ["kind", "name", "contact_person", "email", "phone", "address", "requirements", "agreements", "follow_up_date", "notes", "status"];

/** Inline validation shared by both forms: name required, e-mail format. Errors show after edit/blur or a save attempt. */
function useFormChecks(f: Record<string, string>, open: boolean) {
  const [tried, setTried] = useState(false);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  useEffect(() => { if (open) { setTried(false); setTouched(new Set()); } }, [open]);
  const errors: Record<string, string | null> = {
    name: !f.name?.trim() ? "Enter a name." : null,
    email: !looksLikeEmail(f.email ?? "") ? "Enter a valid e-mail address, e.g. name@company.com." : null,
  };
  const invalid = Object.values(errors).some(Boolean);
  return {
    invalid, tried, setTried,
    show: (k: string) => (tried || touched.has(k) ? errors[k] : null),
    touch: (k: string) => () => setTouched((t) => (t.has(k) ? t : new Set(t).add(k))),
  };
}

function Footer({ onClose, busy, onSave, invalidShown }: { onClose: () => void; busy: boolean; onSave: () => void; invalidShown: boolean }) {
  return <>
    {invalidShown && <span role="status" className="mr-auto self-center text-[12.5px] text-danger">Check the highlighted fields.</span>}
    <Button onClick={onClose} disabled={busy}>Cancel</Button>
    <Button variant="primary" loading={busy} onClick={onSave}>Save</Button>
  </>;
}

export function ClientFormModal({ open, onClose, client, onSaved }: { open: boolean; onClose: () => void; client?: any; onSaved?: (id: number) => void }) {
  const [f, setF] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    const x: Record<string, string> = { kind: "individual", status: "potential" };
    CLIENT_FIELDS.forEach((k) => { if (client?.[k] != null) x[k] = String(client[k]); });
    setF(x);
  }, [open, client]);
  const set = (k: string) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const v = useFormChecks(f, open);
  const save = useAct(() => {
    const body: any = {};
    CLIENT_FIELDS.forEach((k) => { body[k] = f[k] ?? ""; });
    body.name = (f.name ?? "").trim();
    body.follow_up_date = f.follow_up_date || null;
    return client ? patch(`/clients/${client.id}`, body).then(() => ({ id: client.id })) : post("/clients", body);
  }, { ok: client ? "Client updated" : "Client created", invalidate: ["clients", "client"], onDone: (r: any) => { onClose(); onSaved?.(r.id); } });
  const trySave = () => { if (v.invalid) { v.setTried(true); focusFirstInvalid(); return; } save.mutate(); };
  return (
    <Modal open={open} onClose={onClose} wide title={client ? `Edit ${client.name}` : "New client"}
      footer={<Footer onClose={onClose} busy={save.isPending} onSave={trySave} invalidShown={v.tried && v.invalid} />}>
      <div className="space-y-6">
        <p className="text-[12.5px] text-muted"><span className="text-danger" aria-hidden>*</span> Required field</p>
        <FormSection title="Client">
          <Field label="Name" required error={v.show("name")}>
            <Input value={f.name ?? ""} onChange={set("name")} onBlur={v.touch("name")} aria-invalid={!!v.show("name") || undefined} />
          </Field>
          <Field label="Type"><Select value={f.kind ?? "individual"} onChange={set("kind")} options={["individual", "organization"]} /></Field>
          <Field label="Status"><Select value={f.status ?? "potential"} onChange={set("status")} options={CLIENT_STATUSES} /></Field>
          <Field label="Next follow-up" optional><Input type="date" value={f.follow_up_date ?? ""} onChange={set("follow_up_date")} /></Field>
        </FormSection>
        <FormSection title="Contact" className="border-t border-line pt-5">
          <Field label="Contact person" optional><Input value={f.contact_person ?? ""} onChange={set("contact_person")} /></Field>
          <Field label="Email" optional error={v.show("email")}>
            <Input type="email" value={f.email ?? ""} onChange={set("email")} onBlur={v.touch("email")} aria-invalid={!!v.show("email") || undefined} />
          </Field>
          <Field label="Phone" optional><Input type="tel" value={f.phone ?? ""} onChange={set("phone")} /></Field>
          <Field label="Address" optional className="sm:col-span-2"><Textarea value={f.address ?? ""} onChange={set("address")} /></Field>
        </FormSection>
        <FormSection title="Brief and notes" className="border-t border-line pt-5">
          <Field label="Requirements / brief" optional className="sm:col-span-2"><Textarea value={f.requirements ?? ""} onChange={set("requirements")} /></Field>
          <Field label="Agreements" optional hint="Restricted information.">
            <Textarea value={f.agreements ?? ""} onChange={set("agreements")} /></Field>
          <Field label="Notes" optional><Textarea value={f.notes ?? ""} onChange={set("notes")} /></Field>
        </FormSection>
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
  const v = useFormChecks(f, open);
  const save = useAct(() => {
    const body: any = {};
    CONS_FIELDS.forEach((k) => { body[k] = f[k] ?? ""; });
    body.name = (f.name ?? "").trim();
    return consultant ? patch(`/consultants/${consultant.id}`, body).then(() => ({ id: consultant.id })) : post("/consultants", body);
  }, { ok: consultant ? "Saved" : "Created", invalidate: ["consultants", "consultant"], onDone: (r: any) => { onClose(); onSaved?.(r.id); } });
  const trySave = () => { if (v.invalid) { v.setTried(true); focusFirstInvalid(); return; } save.mutate(); };
  return (
    <Modal open={open} onClose={onClose} wide title={consultant ? `Edit ${consultant.name}` : "New consultant / contractor"}
      footer={<Footer onClose={onClose} busy={save.isPending} onSave={trySave} invalidShown={v.tried && v.invalid} />}>
      <div className="space-y-6">
        <p className="text-[12.5px] text-muted"><span className="text-danger" aria-hidden>*</span> Required field</p>
        <FormSection title="Consultant">
          <Field label="Name" required error={v.show("name")}>
            <Input value={f.name ?? ""} onChange={set("name")} onBlur={v.touch("name")} aria-invalid={!!v.show("name") || undefined} />
          </Field>
          <Field label="Category"><Select value={f.category ?? "other"} onChange={set("category")} options={meta.data?.consultant_categories ?? ["other"]} /></Field>
          <Field label="Type"><Select value={f.kind ?? "company"} onChange={set("kind")} options={["company", "individual"]} /></Field>
          <Field label="Contact person" optional><Input value={f.contact_person ?? ""} onChange={set("contact_person")} /></Field>
        </FormSection>
        <FormSection title="Contact" className="border-t border-line pt-5">
          <Field label="Email" optional error={v.show("email")}>
            <Input type="email" value={f.email ?? ""} onChange={set("email")} onBlur={v.touch("email")} aria-invalid={!!v.show("email") || undefined} />
          </Field>
          <Field label="Phone" optional><Input type="tel" value={f.phone ?? ""} onChange={set("phone")} /></Field>
          <Field label="Address" optional className="sm:col-span-2"><Textarea value={f.address ?? ""} onChange={set("address")} /></Field>
        </FormSection>
        <FormSection title="Expertise and notes" className="border-t border-line pt-5">
          <Field label="Expertise" optional><Textarea value={f.expertise ?? ""} onChange={set("expertise")} /></Field>
          <Field label="Notes" optional><Textarea value={f.notes ?? ""} onChange={set("notes")} /></Field>
        </FormSection>
      </div>
    </Modal>
  );
}
