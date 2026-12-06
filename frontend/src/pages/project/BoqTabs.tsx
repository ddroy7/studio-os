import { Fragment, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Plus, Upload } from "lucide-react";
import { download, get, patch, post, upload } from "../../services/api";
import {
  Badge, Button, ErrorBox, Field, Input, Modal, Select, Spinner, Status, Textarea, cx, fmtDate, fmtMoney, titleCase,
} from "../../components/ui";
import { useAct } from "./shared";
import type { TabProps } from "./OverviewTab";

const UNITS = ["nos", "pcs", "sqm", "sqft", "rft", "rm", "m", "cum", "cft", "kg", "ton", "ltr", "set", "lot", "bag", "box", "roll", "sheet", "pair", "ls"];
const DELIVERY = ["not_ordered", "ordered", "partial", "delivered"];
const canWriteBoq = (p: any) => !!p.can_manage || ["architect", "designer"].includes(p.my_role);
const useMaterials = (pid: number) => useQuery({ queryKey: ["materials", pid], queryFn: () => get<any[]>(`/materials?project_id=${pid}`) });
const num = (n: any) => (n == null ? "—" : Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 }));

// ---------------------------------------------------------------- materials (approvals, suppliers, quotations)
export function MaterialsTab({ p, pid }: TabProps) {
  const { data = [], isLoading, error } = useMaterials(pid);
  const [edit, setEdit] = useState<any>(null);
  const [quoteFor, setQuoteFor] = useState<any>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const write = canWriteBoq(p);
  const upd = useAct(({ id, body }: { id: number; body: any }) => patch(`/materials/${id}`, body), { ok: "Material updated", invalidate: [["materials", pid]] });
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <p className="text-[12px] text-muted">Material approvals, supplier quotations and delivery tracking. {!write && "You have view-only access."}</p>
        {write && <Button variant="primary" icon={<Plus size={14} />} onClick={() => setEdit({})}>Add material</Button>}
      </div>
      <ErrorBox error={error} />
      {isLoading ? <Spinner /> : (
        <div className="border border-line overflow-x-auto">
          <table className="ds">
            <thead><tr><th>Code</th><th>Material</th><th>Supplier</th><th className="text-right">Est. rate</th><th className="text-right">Lowest quote</th>
              <th className="text-right">Approved rate</th><th>Approval</th><th>Delivery</th><th>Quotes</th><th /></tr></thead>
            <tbody>
              {data.map((m) => (
                <Fragment key={m.id}>
                  <tr>
                    <td className="font-mono text-[12px]">{m.item_code}</td>
                    <td><div className="font-medium">{m.description}</div>{m.specification && <div className="text-[12px] text-muted">{m.specification}</div>}</td>
                    <td>{m.supplier || "—"}</td>
                    <td className="text-right num">{num(m.estimated_rate)}</td>
                    <td className="text-right num">{num(m.lowest_quote ?? m.quoted_rate)}</td>
                    <td className="text-right num">{num(m.approved_rate)}</td>
                    <td>
                      {p.can_manage ? (
                        <Select aria-label="Approval status" className="!h-8 !w-28" value={m.approval_status} options={["pending", "approved", "rejected"]}
                          onChange={(e) => upd.mutate({ id: m.id, body: { approval_status: e.target.value, ...(e.target.value === "approved" && !m.approved_rate && (m.lowest_quote ?? m.quoted_rate) ? { approved_rate: m.lowest_quote ?? m.quoted_rate } : {}) } })} />
                      ) : <Status value={m.approval_status} />}
                    </td>
                    <td>
                      {write ? <Select aria-label="Delivery status" className="!h-8 !w-32" value={m.delivery_status} options={DELIVERY}
                        onChange={(e) => upd.mutate({ id: m.id, body: { delivery_status: e.target.value } })} /> : titleCase(m.delivery_status)}
                    </td>
                    <td><button className="underline text-[12px]" onClick={() => setExpanded(expanded === m.id ? null : m.id)}>{(m.quotations ?? []).length} quote{(m.quotations ?? []).length === 1 ? "" : "s"}</button></td>
                    <td className="whitespace-nowrap">{write && <><Button size="sm" variant="ghost" onClick={() => setQuoteFor(m)}>Add quote</Button><Button size="sm" variant="ghost" onClick={() => setEdit(m)}>Edit</Button></>}</td>
                  </tr>
                  {expanded === m.id && (
                    <tr>
                      <td colSpan={10} className="bg-surface">
                        {(m.quotations ?? []).length ? (
                          <table className="ds"><thead><tr><th>Supplier</th><th className="text-right">Rate</th><th>Quoted on</th><th>Notes</th><th /></tr></thead><tbody>
                            {m.quotations.map((q: any, i: number) => (
                              <tr key={q.id}><td>{q.supplier_name}{i === 0 && <span className="ml-1.5"><Badge tone="ok">Lowest</Badge></span>}</td><td className="text-right num">{num(q.rate)}</td>
                                <td>{fmtDate(q.quoted_on)}</td><td className="text-[12px]">{q.notes || "—"}</td>
                                <td>{write && <Button size="sm" variant="ghost" onClick={() => upd.mutate({ id: m.id, body: { quoted_rate: q.rate, ...(q.supplier_id ? { supplier_id: q.supplier_id } : {}) } })}>Use quote</Button>}</td></tr>
                            ))}
                          </tbody></table>
                        ) : <span className="text-[12px] text-muted">No supplier quotations yet.</span>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {!data.length && <div className="p-3 text-muted text-[12px]">No materials yet.</div>}
        </div>
      )}
      {edit && <MaterialModal m={edit} p={p} pid={pid} onClose={() => setEdit(null)} />}
      {quoteFor && <QuoteModal m={quoteFor} p={p} pid={pid} onClose={() => setQuoteFor(null)} />}
    </div>
  );
}

function MaterialModal({ m, p, pid, onClose }: TabProps & { m: any; onClose: () => void }) {
  const isNew = !m.id;
  const [f, setF] = useState({
    item_code: m.item_code ?? "", description: m.description ?? "", specification: m.specification ?? "", unit: m.unit ?? "nos",
    quantity: m.quantity ?? "", estimated_rate: m.estimated_rate ?? "", quoted_rate: m.quoted_rate ?? "", approved_rate: m.approved_rate ?? "",
    supplier_id: m.supplier_id ?? "",
  });
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const n = (v: any) => (v === "" || v == null ? null : Number(v));
  const save = useAct(() => {
    const body: any = { item_code: f.item_code.trim() || null, description: f.description.trim(), specification: f.specification, unit: f.unit,
      quantity: n(f.quantity) ?? 0, estimated_rate: n(f.estimated_rate), quoted_rate: n(f.quoted_rate), supplier_id: f.supplier_id ? Number(f.supplier_id) : null };
    if (p.can_manage) body.approved_rate = n(f.approved_rate);
    return isNew ? post("/materials", { project_id: pid, ...body }) : patch(`/materials/${m.id}`, body);
  }, { ok: isNew ? "Material added" : "Material saved", invalidate: [["materials", pid]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title={isNew ? "Add material / BOQ item" : `Edit ${m.item_code}`} wide footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.description.trim() || save.isPending} onClick={() => save.mutate(undefined)}>Save</Button>
    </>}>
      <div className="grid grid-cols-4 gap-3">
        <Field label="Item code" hint={isNew ? "Auto if blank" : undefined}><Input value={f.item_code} onChange={(e) => set("item_code", e.target.value)} /></Field>
        <Field label="Description" className="col-span-3"><Input value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
        <Field label="Unit"><Select value={f.unit} onChange={(e) => set("unit", e.target.value)} options={UNITS.map((u) => ({ value: u, label: u }))} /></Field>
        <Field label="Quantity"><Input type="number" min={0} value={f.quantity} onChange={(e) => set("quantity", e.target.value)} /></Field>
        <Field label="Estimated rate"><Input type="number" min={0} value={f.estimated_rate} onChange={(e) => set("estimated_rate", e.target.value)} /></Field>
        <Field label="Quoted rate"><Input type="number" min={0} value={f.quoted_rate} onChange={(e) => set("quoted_rate", e.target.value)} /></Field>
        {p.can_manage && <Field label="Approved rate"><Input type="number" min={0} value={f.approved_rate} onChange={(e) => set("approved_rate", e.target.value)} /></Field>}
        <Field label="Supplier" className="col-span-3"><Select value={f.supplier_id} onChange={(e) => set("supplier_id", e.target.value)}
          options={(p.consultants ?? []).map((c: any) => ({ value: c.id, label: c.name }))} placeholder="—" /></Field>
      </div>
      <Field label="Specification"><Textarea value={f.specification} onChange={(e) => set("specification", e.target.value)} /></Field>
    </Modal>
  );
}

function QuoteModal({ m, p, pid, onClose }: TabProps & { m: any; onClose: () => void }) {
  const [f, setF] = useState({ supplier_id: "", supplier_name: "", rate: "", quoted_on: "", notes: "" });
  const save = useAct(() => post(`/materials/${m.id}/quotations`, { supplier_id: f.supplier_id ? Number(f.supplier_id) : null,
    supplier_name: f.supplier_name.trim(), rate: Number(f.rate), quoted_on: f.quoted_on || null, notes: f.notes }),
    { ok: "Quotation added", invalidate: [["materials", pid]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title={`Supplier quotation · ${m.description}`} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={f.rate === "" || (!f.supplier_id && !f.supplier_name.trim()) || save.isPending} onClick={() => save.mutate(undefined)}>Add quotation</Button>
    </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Linked supplier"><Select value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })} options={(p.consultants ?? []).map((c: any) => ({ value: c.id, label: c.name }))} placeholder="—" /></Field>
        <Field label="Or supplier name"><Input value={f.supplier_name} onChange={(e) => setF({ ...f, supplier_name: e.target.value })} /></Field>
        <Field label={`Rate per ${m.unit}`}><Input type="number" min={0} value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></Field>
        <Field label="Quoted on"><Input type="date" value={f.quoted_on} onChange={(e) => setF({ ...f, quoted_on: e.target.value })} /></Field>
      </div>
      <Field label="Notes"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </Modal>
  );
}

// ---------------------------------------------------------------- BOQ (quantities, amounts, import/export)
export function BoqTab({ p, pid }: TabProps) {
  const { data = [], isLoading, error } = useMaterials(pid);
  const [edit, setEdit] = useState<any>(null);
  const [importing, setImporting] = useState(false);
  const write = canWriteBoq(p);
  const total = data.reduce((a, m) => a + (m.amount ?? 0), 0);
  const estTotal = data.reduce((a, m) => a + (m.quantity ?? 0) * (m.estimated_rate ?? 0), 0);
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <div className="text-[12px] text-muted">Amount uses approved rate, else quoted rate, else estimated rate.</div>
        <div className="flex gap-2">
          <Button icon={<Download size={14} />} onClick={() => download(`/materials/export?project_id=${pid}&fmt=csv`)}>Export CSV</Button>
          <Button icon={<Download size={14} />} onClick={() => download(`/materials/export?project_id=${pid}&fmt=xlsx`)}>Export XLSX</Button>
          {write && <Button icon={<Upload size={14} />} onClick={() => setImporting(true)}>Import</Button>}
          {write && <Button variant="primary" icon={<Plus size={14} />} onClick={() => setEdit({})}>Add item</Button>}
        </div>
      </div>
      <ErrorBox error={error} />
      {isLoading ? <Spinner /> : (
        <div className="border border-line overflow-x-auto">
          <table className="ds">
            <thead><tr><th>Item</th><th>Description</th><th>Unit</th><th className="text-right">Qty</th><th className="text-right">Est. rate</th>
              <th className="text-right">Quoted</th><th className="text-right">Approved</th><th className="text-right">Amount</th><th>Status</th></tr></thead>
            <tbody>
              {data.map((m) => (
                <tr key={m.id} className={write ? "cursor-pointer" : ""} onClick={write ? () => setEdit(m) : undefined}>
                  <td className="font-mono text-[12px]">{m.item_code}</td>
                  <td>{m.description}</td>
                  <td>{m.unit}</td>
                  <td className="text-right num">{num(m.quantity)}</td>
                  <td className="text-right num">{num(m.estimated_rate)}</td>
                  <td className="text-right num">{num(m.quoted_rate)}</td>
                  <td className="text-right num">{num(m.approved_rate)}</td>
                  <td className="text-right num font-medium">{num(m.amount)}</td>
                  <td><Status value={m.approval_status} /></td>
                </tr>
              ))}
            </tbody>
            {data.length > 0 && (
              <tfoot>
                <tr className="border-t border-line-strong">
                  <td colSpan={7} className="text-right text-[13px] font-semibold text-muted px-2 py-1.5">Estimated total</td><td className="text-right num px-2">{num(estTotal)}</td><td />
                </tr>
                <tr>
                  <td colSpan={7} className="text-right text-[13px] font-semibold px-2 py-1.5">Current total</td><td className="text-right num font-semibold px-2">{fmtMoney(total)}</td><td />
                </tr>
              </tfoot>
            )}
          </table>
          {!data.length && <div className="p-3 text-muted text-[12px]">The BOQ is empty. Add items or import a CSV/XLSX file.</div>}
        </div>
      )}
      {edit && <MaterialModal m={edit} p={p} pid={pid} onClose={() => setEdit(null)} />}
      {importing && <ImportModal pid={pid} onClose={() => setImporting(false)} />}
    </div>
  );
}

function ImportModal({ pid, onClose }: { pid: number; onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<any>(null);
  const send = (dry: boolean) => {
    const fd = new FormData();
    fd.append("file", file!);
    return upload(`/materials/import?project_id=${pid}&dry_run=${dry}`, fd);
  };
  const dry = useAct(() => send(true), { onDone: setPreview });
  const commit = useAct(() => send(false), {
    invalidate: [["materials", pid], ["project-activity", pid]],
    ok: (r) => (r.saved ? `Imported ${r.valid_rows} rows` : "Nothing imported — fix the errors first"),
    onDone: (r) => (r.saved ? onClose() : setPreview(r)),
  });
  return (
    <Modal open onClose={onClose} title="Import BOQ" wide footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button disabled={!file || dry.isPending} onClick={() => dry.mutate(undefined)}>Validate (dry run)</Button>
      <Button variant="primary" disabled={!preview || preview.errors.length > 0 || !preview.valid_rows || commit.isPending} onClick={() => commit.mutate(undefined)}>
        Import {preview?.valid_rows ?? 0} rows
      </Button>
    </>}>
      <p className="text-[12px] text-muted">CSV or XLSX with a header row. Columns: item_code, description, specification, unit, quantity, estimated_rate, quoted_rate, approved_rate.
        Rows are appended; nothing is saved until you confirm after a clean dry run. Spreadsheet formulas and macros are never executed.</p>
      <Field label="File">
        <input ref={fileRef} type="file" accept=".csv,.xlsx" className="text-[12.5px]"
          onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} />
      </Field>
      {preview && (
        <div className={cx("border p-2 text-[12.5px]", preview.errors.length ? "border-danger" : "border-ok")}>
          <div><strong className="num">{preview.valid_rows}</strong> valid rows · <strong className={cx("num", preview.errors.length && "text-danger")}>{preview.errors.length}</strong> errors</div>
          {preview.errors.length > 0 && (
            <table className="ds mt-2"><thead><tr><th className="w-16">Row</th><th>Error</th></tr></thead><tbody>
              {preview.errors.map((e: any, i: number) => <tr key={i}><td className="num">{e.row}</td><td className="text-danger">{e.error}</td></tr>)}
            </tbody></table>
          )}
          {!preview.errors.length && <div className="text-ok mt-1">Ready to import.</div>}
        </div>
      )}
    </Modal>
  );
}

