import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Download, FileArchive, FileText, Send, Truck } from "lucide-react";
import { download, errMsg, get, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Button, ErrorBox, Field, Input, KV, Modal, Page, PageHeader, Panel, Select, Spinner, Status, Textarea, fmtDate,
  fmtDateTime, fmtSize, titleCase, toast, todayISO } from "../components/ui";

const METHODS = [
  { value: "hand", label: "By hand" }, { value: "courier", label: "Courier" }, { value: "email_manual", label: "Email (sent manually)" },
  { value: "usb", label: "USB / physical media" }, { value: "other", label: "Other" },
];

export default function TransmittalDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { has } = useAuth();
  const [approveOpen, setApproveOpen] = useState(false);
  const [delivOpen, setDelivOpen] = useState(false);
  const [method, setMethod] = useState("hand");
  const [delivDate, setDelivDate] = useState(todayISO());
  const [notes, setNotes] = useState("");
  const q = useQuery({ queryKey: ["transmittal", id], queryFn: () => get<any>(`/transmittals/${id}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["transmittal", id] }); qc.invalidateQueries({ queryKey: ["transmittals"] }); };
  const submit = useMutation({ mutationFn: () => post(`/transmittals/${id}/submit`), onSuccess: () => { toast.ok("Submitted for approval"); refresh(); }, onError: (e) => toast.error(errMsg(e)) });
  const approve = useMutation({
    mutationFn: () => post(`/transmittals/${id}/approve`),
    onSuccess: () => { toast.ok("Approved — immutable snapshots stored"); setApproveOpen(false); refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const deliver = useMutation({
    mutationFn: () => post(`/transmittals/${id}/delivered`, {
      delivery_method: method,
      confirmation: [`Delivered on ${delivDate}.`, notes.trim()].filter(Boolean).join(" "),
    }),
    onSuccess: () => { toast.ok("Delivery recorded"); setDelivOpen(false); setNotes(""); refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (q.isLoading) return <><PageHeader title="Transmittal" /><Page><Spinner /></Page></>;
  if (q.error) return <><PageHeader title="Transmittal" /><Page><ErrorBox error={q.error} /></Page></>;
  const t = q.data;
  const approved = ["approved", "issued"].includes(t.status);
  const docs: any[] = t.documents ?? [];
  return (
    <>
      <PageHeader title={<span className="flex items-center gap-2">{t.number} <Status value={t.status} /></span>} subtitle={t.subject}
        crumbs={[{ label: "Projects", to: "/projects" }, ...(t.project ? [{ label: t.project.code, to: `/projects/${t.project.id}` }] : []), { label: t.number }]}
        actions={<>
          {t.status === "draft" && <Button icon={<Send size={13} />} disabled={submit.isPending} onClick={() => submit.mutate()}>Submit for approval</Button>}
          {["draft", "pending_approval"].includes(t.status) && has("transmittals.approve") && (
            <Button variant="primary" icon={<Check size={13} />} onClick={() => setApproveOpen(true)}>Approve</Button>
          )}
          {approved && <Button icon={<Truck size={13} />} onClick={() => setDelivOpen(true)}>{t.delivered_at ? "Update delivery record" : "Record delivery"}</Button>}
          <Button icon={<FileText size={13} />} onClick={() => download(`/transmittals/${t.id}/pdf`)}>PDF</Button>
          <Button icon={<FileArchive size={13} />} disabled={!approved} title={approved ? "" : "Available after approval"} onClick={() => download(`/transmittals/${t.id}/zip`)}>ZIP</Button>
        </>} />
      <Page>
        <div className="grid lg:grid-cols-2 gap-5">
          <Panel title="Transmittal">
            <KV items={[
              ["Number", t.number],
              ["Project", t.project ? <Link className="hover:underline" to={`/projects/${t.project.id}`}>{t.project.code} · {t.project.name}</Link> : "—"],
              ["Subject", t.subject],
              ["Purpose", titleCase(t.purpose)],
              ["Issue date", fmtDate(t.issue_date)],
              ["Prepared by", t.sender_name || "—"],
              ["Remarks", t.remarks || "—"],
            ]} />
          </Panel>
          <Panel title="Recipient & status">
            <KV items={[
              ["Organization", t.organization || "—"],
              ["Attention", t.recipient_name || "—"],
              ["Contact", t.recipient_contact || "—"],
              ["Status", <Status value={t.status} />],
              ["Approved by", t.approved_by_name ? `${t.approved_by_name} · ${fmtDateTime(t.approved_at)}` : "—"],
              ["Delivery", t.delivered_at ? `${titleCase(METHODS.find((m) => m.value === t.delivery_method)?.label ?? t.delivery_method)} · recorded ${fmtDateTime(t.delivered_at)}` : "Not recorded"],
              ["Delivery notes", t.delivery_confirmation || "—"],
            ]} />
          </Panel>
        </div>
        <Panel title={`Documents (${docs.length})`} pad={false}>
          <div className="overflow-x-auto">
            <table className="ds">
              <thead><tr><th>Drawing no.</th><th>Title</th><th>Rev</th><th>Format</th><th className="text-right">Copies</th><th>Snapshot (SHA-256)</th><th>Remarks</th><th /></tr></thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.id}>
                    <td>{d.drawing_number || "—"}</td>
                    <td>{d.file_id ? <Link to={`/files?file=${d.file_id}`} className="hover:underline">{d.title || "—"}</Link> : d.title || "—"}</td>
                    <td>{d.revision || "—"}</td>
                    <td>{d.file_format || "—"}</td>
                    <td className="num text-right">{d.copies}</td>
                    <td className="font-mono text-[11px]">{d.snapshot ? <span title={d.snapshot.sha256}>{d.snapshot.sha256.slice(0, 16)}… <span className="text-muted">{fmtSize(d.snapshot.size)}</span></span>
                      : <span className="text-muted font-sans">{d.file_id ? "Frozen on approval" : "No file"}</span>}</td>
                    <td className="text-[12px]">{d.remarks || "—"}</td>
                    <td>{d.snapshot && (
                      <button aria-label={`Download snapshot of ${d.title}`} className="p-1 hover:bg-surface" onClick={() => download(`/files/versions/${d.snapshot.id}/download`)}><Download size={13} /></button>
                    )}</td>
                  </tr>
                ))}
                {docs.length === 0 && <tr><td colSpan={8} className="text-muted">No documents listed.</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>
        <div className="text-[11px] text-muted">The system does not email transmittals. Download the PDF/ZIP, deliver it yourself, then record how and when it was delivered.</div>
      </Page>

      <Modal open={approveOpen} onClose={() => setApproveOpen(false)} title={`Approve ${t.number}`} footer={<>
        <Button onClick={() => setApproveOpen(false)}>Cancel</Button>
        <Button variant="primary" disabled={approve.isPending} onClick={() => approve.mutate()}>{approve.isPending ? "Freezing snapshots…" : "Approve and freeze snapshots"}</Button>
      </>}>
        <p>Approving stores an immutable copy (with SHA-256 checksum) of every listed file as it exists now. Linked drawings are marked as issued.</p>
        <p className="text-muted text-[12px]">This cannot be undone. Later changes to the source files will not affect the issued set.</p>
      </Modal>

      <Modal open={delivOpen} onClose={() => setDelivOpen(false)} title="Record delivery" footer={<>
        <Button onClick={() => setDelivOpen(false)}>Cancel</Button>
        <Button variant="primary" disabled={deliver.isPending} onClick={() => deliver.mutate()}>Record delivery</Button>
      </>}>
        <p className="text-[12px] text-muted">Records a delivery you made outside the system. Nothing is sent from here.</p>
        <Field label="Delivery method"><Select value={method} onChange={(e) => setMethod(e.target.value)} options={METHODS} /></Field>
        <Field label="Delivery date"><Input type="date" value={delivDate} onChange={(e) => setDelivDate(e.target.value)} /></Field>
        <Field label="Notes / confirmation" hint="e.g. received by, courier tracking number"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </Modal>
    </>
  );
}
