import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ApiError, errMsg, get, post } from "../../services/api";
import { AlertTriangle } from "lucide-react";
import { Button, Checkbox, Field, Input, Modal, Select, Textarea, sentence, toast } from "../../components/ui";
import { FilePicker, MultiUserSelect, ProjectSelect, useMeta, type FileLite } from "../../components/pickers";

type Blocked = { message: string; items: string[] };

export function ComposeTransfer({ open, onClose, initialFileId, initialProjectId }: {
  open: boolean; onClose: () => void; initialFileId?: number | null; initialProjectId?: number | null;
}) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const meta = useMeta();
  const [to, setTo] = useState<number[]>([]);
  const [cc, setCc] = useState<number[]>([]);
  const [projectId, setProjectId] = useState<number | null>(initialProjectId ?? null);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [purpose, setPurpose] = useState("for_information");
  const [priority, setPriority] = useState("normal");
  const [expires, setExpires] = useState("");
  const [ack, setAck] = useState(true);
  const [files, setFiles] = useState<FileLite[]>([]);
  const [blocked, setBlocked] = useState<Blocked | null>(null);

  // preload a file passed as ?file=ID
  useEffect(() => {
    if (!open || !initialFileId) return;
    get<any>(`/files/${initialFileId}`).then((f) => {
      setFiles((cur) => cur.some((x) => x.id === f.id) ? cur : [...cur, { id: f.id, name: f.name, rel_path: f.rel_path, size: f.size,
        revision: f.revision, category: f.category, actions: f.actions }]);
      if (!subject) setSubject(f.name);
      if (f.project_id && !projectId) setProjectId(f.project_id);
    }).catch((e) => toast.error(errMsg(e)));
  }, [open, initialFileId]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => {
    setTo([]); setCc([]); setSubject(""); setMessage(""); setPurpose("for_information"); setPriority("normal");
    setExpires(""); setAck(true); setFiles([]); setBlocked(null);
  };
  const m = useMutation({
    mutationFn: (v: { send: boolean; grant_access: boolean }) => post<any>("/transfers", {
      to, cc, project_id: projectId, task_id: null, subject, message, file_ids: files.map((f) => f.id), purpose, priority,
      ack_required: ack, expires_on: expires || null, send: v.send, grant_access: v.grant_access,
    }),
    onSuccess: (d, v) => {
      toast.ok(v.send ? "Files sent" : "Draft saved");
      qc.invalidateQueries({ queryKey: ["transfers"] });
      reset();
      onClose();
      nav(`/transfers/${d.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409 && e.detail?.code === "recipient_access") {
        setBlocked({ message: e.detail.message, items: e.detail.items ?? [] });
      } else toast.error(errMsg(e));
    },
  });
  const canShareAll = files.length > 0 && files.every((f) => f.actions?.includes("share"));
  const ready = to.length > 0 && subject.trim() && files.length > 0;
  return (
    <Modal open={open} onClose={onClose} title="Send files" wide footer={
      <>
        <Button onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button onClick={() => m.mutate({ send: false, grant_access: false })} loading={m.isPending && !m.variables?.send} disabled={m.isPending}>Save as draft</Button>
        <Button variant="primary" onClick={() => { setBlocked(null); m.mutate({ send: true, grant_access: false }); }}
          loading={m.isPending && !!m.variables?.send && !m.variables?.grant_access} disabled={!ready || m.isPending}>Send</Button>
      </>
    }>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="To" required><MultiUserSelect value={to} onChange={(v) => { setTo(v); setBlocked(null); }} /></Field>
        <Field label="Cc" optional><MultiUserSelect value={cc} onChange={(v) => { setCc(v); setBlocked(null); }} /></Field>
        <Field label="Project" optional><ProjectSelect value={projectId} onChange={setProjectId} placeholder="No project" /></Field>
        <Field label="Purpose">
          <Select value={purpose} onChange={(e) => setPurpose(e.target.value)} options={(meta.data?.transfer_purposes ?? ["for_information"]).map((p: string) => ({ value: p, label: sentence(p) }))} />
        </Field>
        <Field label="Subject" required className="sm:col-span-2"><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
        <Field label="Message" optional className="sm:col-span-2"><Textarea value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        <Field label="Priority"><Select value={priority} onChange={(e) => setPriority(e.target.value)} options={meta.data?.priorities ?? ["low", "normal", "high", "urgent"]} /></Field>
        <Field label="Due / expires on" optional><Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></Field>
        <div className="sm:col-span-2">
          <div className="flex items-baseline gap-1.5 mb-1 text-[13px] font-medium">Attachments<span className="text-danger" aria-hidden>*</span><span className="sr-only">(required)</span></div>
          <FilePicker value={files} onChange={(v) => { setFiles(v); setBlocked(null); }} projectId={projectId} requireAction="download" />
          <div className="text-[12.5px] text-muted mt-1">Only files you may download or share can be attached. Recipients receive a reference to the exact file state; nothing is copied out of project storage.</div>
        </div>
        <div className="sm:col-span-2"><Checkbox label="Recipients must acknowledge receipt" checked={ack} onChange={setAck} /></div>
        {["for_construction", "final_delivery"].includes(purpose) && (
          <div className="sm:col-span-2 text-[12.5px] text-warn bg-warn-bg border border-warn/40 rounded-sm px-3 py-2 flex gap-2 items-start">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />Formal purpose: an immutable snapshot of each file is stored when sent.</div>
        )}
      </div>
      {blocked && (
        <div role="alert" className="border border-warn/40 bg-warn-bg rounded-sm p-4 space-y-2 text-[13px]">
          <div className="font-semibold text-warn flex items-center gap-1.5"><AlertTriangle size={15} aria-hidden />{blocked.message}</div>
          <ul className="list-disc pl-5">{blocked.items.map((i) => <li key={i}>{i}</li>)}</ul>
          {canShareAll ? (
            <div className="flex items-center gap-3 flex-wrap">
              <Button variant="primary" loading={m.isPending && !!m.variables?.grant_access} disabled={m.isPending} onClick={() => m.mutate({ send: true, grant_access: true })}>Grant access and send</Button>
              <span className="text-[12.5px] text-muted">Grants view, preview and download on these files to the listed recipients. Recorded in the audit log.</span>
            </div>
          ) : (
            <div className="text-[12.5px] text-muted">You do not have share permission on every file. Remove these recipients or ask the project manager to grant access.</div>
          )}
        </div>
      )}
    </Modal>
  );
}
