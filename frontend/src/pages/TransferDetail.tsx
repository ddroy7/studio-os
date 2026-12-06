import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Check, Download, FolderOpen, KeyRound, Send } from "lucide-react";
import { download, errMsg, get, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Avatar, Badge, Button, ErrorBox, Field, KV, Modal, Page, PageHeader, Panel, Priority, Spinner, Textarea, fmtDate, fmtDateTime, fmtSize,
  sentence, toast } from "../components/ui";
import { FileIcon, RequestAccessForm } from "./files/common";

export default function TransferDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { me } = useAuth();
  const [reqFile, setReqFile] = useState<any>(null);
  const [ackOpen, setAckOpen] = useState(false);
  const [ackNote, setAckNote] = useState("");
  const q = useQuery({ queryKey: ["transfer", id], queryFn: () => get<any>(`/transfers/${id}`) });
  const done = (msg: string) => () => { toast.ok(msg); qc.invalidateQueries({ queryKey: ["transfer", id] }); qc.invalidateQueries({ queryKey: ["transfers"] }); };
  const ack = useMutation({
    mutationFn: () => post(`/transfers/${id}/acknowledge`, { note: ackNote.trim() }),
    onSuccess: () => { setAckOpen(false); setAckNote(""); done("Receipt acknowledged; the sender was notified")(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const archive = useMutation({ mutationFn: () => post(`/transfers/${id}/archive`), onSuccess: done("Archived"), onError: (e) => toast.error(errMsg(e)) });
  const send = useMutation({ mutationFn: () => post(`/transfers/${id}/send`), onSuccess: done("Draft sent"), onError: (e) => toast.error(errMsg(e)) });

  if (q.isLoading) return <><PageHeader title="Transfer" crumbs={[{ label: "File transfers", to: "/transfers" }]} /><Page><Spinner /></Page></>;
  if (q.error) return <><PageHeader title="Transfer" crumbs={[{ label: "File transfers", to: "/transfers" }]} /><Page><ErrorBox error={q.error} /></Page></>;
  const t = q.data;
  const isSender = t.sender?.id === me?.user.id;
  const mine = t.my_receipt;
  const archived = (isSender && t.sender_archived) || mine?.archived;
  const atts: any[] = t.attachments ?? [];
  const rcpts: any[] = t.recipients ?? [];
  const ackedCount = rcpts.filter((r) => r.acknowledged_at).length;
  return (
    <>
      <PageHeader title={t.subject} crumbs={[{ label: "File transfers", to: "/transfers" }, { label: `Transfer #${t.id}` }]}
        subtitle={<span className="flex gap-2 items-center flex-wrap">
          {t.status === "draft" ? <Badge>Draft</Badge> : <Badge tone="info">Sent</Badge>}
          {archived && <Badge>Archived</Badge>}
          <Priority value={t.priority} />
          <span>{sentence(t.purpose)}</span>
          {t.sender?.name && <span>· from {t.sender.name}</span>}
        </span>}
        actions={<>
          {isSender && t.status === "draft" && <Button variant="primary" icon={<Send size={15} />} loading={send.isPending} onClick={() => send.mutate()}>Send draft</Button>}
          {mine && !mine.acknowledged_at && t.status === "sent" && (
            <Button variant="primary" icon={<Check size={15} />} onClick={() => setAckOpen(true)}>Acknowledge receipt</Button>
          )}
          {t.status === "sent" && !archived && <Button icon={<Archive size={15} />} loading={archive.isPending} onClick={() => archive.mutate()}>Archive</Button>}
        </>} />
      <Page>
        <div className="grid min-[1400px]:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
          <div className="space-y-6 min-w-0">
            <Panel title="Message">
              {t.message ? <div className="whitespace-pre-wrap">{t.message}</div> : <div className="text-muted">No message.</div>}
            </Panel>
            <Panel title="Attachments" subtitle={`${atts.length} ${atts.length === 1 ? "file" : "files"} referenced from project storage`} pad={false}>
              <div className="overflow-x-auto">
                <table className="ds">
                  <thead><tr><th>Name</th><th>Revision</th><th className="text-right">Size</th><th>Checksum at send</th><th>Your access</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {atts.map((a: any) => (
                      <tr key={a.id}>
                        <td>
                          <span className="flex items-center gap-2 min-w-[180px]"><FileIcon f={{ extension: a.name?.split(".").pop() }} size={16} /><span className="break-words">{a.name}</span></span>
                          {a.changed_since_sent && <div className="mt-1"><Badge tone="warn">Changed since sent</Badge></div>}
                        </td>
                        <td>{a.revision || "—"}</td>
                        <td className="num text-right whitespace-nowrap">{fmtSize(a.size)}</td>
                        <td className="font-mono text-[12px]" title={a.sha256}>{a.sha256 ? a.sha256.slice(0, 12) + "…" : "—"}</td>
                        <td>{a.has_access ? (a.can_download ? <Badge tone="ok">Can download</Badge> : <Badge>View only</Badge>) : <Badge tone="danger">No access</Badge>}</td>
                        <td className="whitespace-nowrap text-right">
                          <span className="inline-flex gap-1">
                            {a.has_access && <Link to={`/files?file=${a.file_id}`} className="inline-flex items-center gap-1.5 h-8 px-2.5 text-[13px] rounded-sm hover:bg-surface"><FolderOpen size={14} aria-hidden />Open</Link>}
                            {a.can_download && <Button size="sm" variant="ghost" icon={<Download size={14} />} onClick={() => download(`/files/${a.file_id}/download`)}>Download</Button>}
                            {!a.can_download && !isSender && <Button size="sm" icon={<KeyRound size={14} />} onClick={() => setReqFile(a)}>Request access</Button>}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {atts.length === 0 && <tr><td colSpan={6} className="text-muted">No attachments.</td></tr>}
                  </tbody>
                </table>
              </div>
              <p className="px-4 py-3 text-[12.5px] text-muted border-t border-line">
                Attachments reference files in project storage. “Changed since sent” means the source file’s checksum no longer matches the state that was sent.
              </p>
            </Panel>
            <Panel title="Recipients" subtitle={t.ack_required ? `${ackedCount} of ${rcpts.length} acknowledged` : "Acknowledgment not required"} pad={false}>
              <div className="overflow-x-auto">
                <table className="ds">
                  <thead><tr><th>Recipient</th><th>Type</th><th>Read</th><th>Acknowledged</th></tr></thead>
                  <tbody>
                    {rcpts.map((r: any) => (
                      <tr key={r.id}>
                        <td>
                          <span className="flex items-center gap-2.5">
                            <Avatar name={r.user?.name} size={28} />
                            <span className="min-w-0">{r.user?.name}<span className="block text-[12px] text-muted">{r.user?.designation}</span></span>
                          </span>
                        </td>
                        <td><Badge>{r.kind === "cc" ? "Cc" : sentence(r.kind)}</Badge></td>
                        <td className="num whitespace-nowrap">{r.read_at ? fmtDateTime(r.read_at) : <span className="text-muted">Unread</span>}</td>
                        <td className="whitespace-nowrap">{r.acknowledged_at ? <Badge tone="ok"><span className="num">{fmtDateTime(r.acknowledged_at)}</span></Badge>
                          : t.ack_required ? <Badge tone="warn">Pending</Badge> : <span className="text-muted">Not required</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
          <Panel title="Details">
            <KV items={[
              ["From", t.sender?.name],
              ["Project", t.project ? <Link className="hover:underline" to={`/projects/${t.project.id}`}>{t.project.code} · {t.project.name}</Link> : "—"],
              ["Purpose", sentence(t.purpose)],
              ["Priority", sentence(t.priority)],
              ["Sent", <span className="num">{fmtDateTime(t.sent_at)}</span>],
              ["Due / expires", <span className="num">{fmtDate(t.expires_on)}</span>],
              ["Acknowledgment", t.ack_required ? "Required" : "Not required"],
              ...(mine ? [["Your receipt", mine.acknowledged_at ? `Acknowledged ${fmtDateTime(mine.acknowledged_at)}` : "Not yet acknowledged"] as [string, string]] : []),
            ]} />
          </Panel>
        </div>
      </Page>
      <Modal open={!!reqFile} onClose={() => setReqFile(null)} title={`Request access — ${reqFile?.name ?? ""}`}>
        {reqFile && <RequestAccessForm fileId={reqFile.file_id} onDone={() => setReqFile(null)} />}
      </Modal>
      <Modal open={ackOpen} onClose={() => setAckOpen(false)} title="Acknowledge receipt" footer={<>
        <Button onClick={() => setAckOpen(false)}>Cancel</Button>
        <Button variant="primary" icon={<Check size={15} />} loading={ack.isPending} onClick={() => ack.mutate()}>Acknowledge</Button>
      </>}>
        <p className="text-[13.5px]">Confirms to {t.sender?.name ?? "the sender"} that you received these files.</p>
        <Field label="Note to the sender" optional><Textarea value={ackNote} onChange={(e) => setAckNote(e.target.value)} /></Field>
      </Modal>
    </>
  );
}
