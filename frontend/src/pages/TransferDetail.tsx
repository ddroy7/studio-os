import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Check, Download, FolderOpen, Send } from "lucide-react";
import { download, errMsg, get, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Badge, Button, ErrorBox, KV, Modal, Page, PageHeader, Panel, Priority, Spinner, fmtDate, fmtDateTime, fmtSize,
  titleCase, toast } from "../components/ui";
import { RequestAccessForm } from "./files/common";

export default function TransferDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { me } = useAuth();
  const [reqFile, setReqFile] = useState<any>(null);
  const q = useQuery({ queryKey: ["transfer", id], queryFn: () => get<any>(`/transfers/${id}`) });
  const done = (msg: string) => () => { toast.ok(msg); qc.invalidateQueries({ queryKey: ["transfer", id] }); qc.invalidateQueries({ queryKey: ["transfers"] }); };
  const ack = useMutation({ mutationFn: () => post(`/transfers/${id}/acknowledge`, { note: window.prompt("Optional note to the sender") ?? "" }), onSuccess: done("Receipt acknowledged; the sender was notified"), onError: (e) => toast.error(errMsg(e)) });
  const archive = useMutation({ mutationFn: () => post(`/transfers/${id}/archive`), onSuccess: done("Archived"), onError: (e) => toast.error(errMsg(e)) });
  const send = useMutation({ mutationFn: () => post(`/transfers/${id}/send`), onSuccess: done("Draft sent"), onError: (e) => toast.error(errMsg(e)) });

  if (q.isLoading) return <><PageHeader title="Transfer" /><Page><Spinner /></Page></>;
  if (q.error) return <><PageHeader title="Transfer" crumbs={[{ label: "Transfers", to: "/transfers" }]} /><Page><ErrorBox error={q.error} /></Page></>;
  const t = q.data;
  const isSender = t.sender?.id === me?.user.id;
  const mine = t.my_receipt;
  const archived = (isSender && t.sender_archived) || mine?.archived;
  return (
    <>
      <PageHeader title={t.subject} crumbs={[{ label: "Transfers", to: "/transfers" }, { label: `#${t.id}` }]}
        subtitle={<span className="flex gap-2 items-center">{t.status === "draft" ? <Badge>Draft</Badge> : <Badge tone="info">Sent</Badge>}<Priority value={t.priority} />{titleCase(t.purpose)}</span>}
        actions={<>
          {isSender && t.status === "draft" && <Button variant="primary" icon={<Send size={13} />} disabled={send.isPending} onClick={() => send.mutate()}>Send draft</Button>}
          {mine && !mine.acknowledged_at && t.status === "sent" && (
            <Button variant="primary" icon={<Check size={13} />} disabled={ack.isPending} onClick={() => ack.mutate()}>Acknowledge receipt</Button>
          )}
          {t.status === "sent" && !archived && <Button icon={<Archive size={13} />} onClick={() => archive.mutate()}>Archive</Button>}
        </>} />
      <Page>
        <div className="grid lg:grid-cols-[1fr_320px] gap-5">
          <div className="space-y-5">
            <Panel title="Message">
              {t.message ? <div className="whitespace-pre-wrap">{t.message}</div> : <div className="text-muted">No message.</div>}
            </Panel>
            <Panel title={`Attachments (${t.attachments?.length ?? 0})`} pad={false}>
              <div className="overflow-x-auto">
                <table className="ds">
                  <thead><tr><th>Name</th><th>Rev</th><th>Size</th><th>Checksum at send</th><th>Access</th><th /></tr></thead>
                  <tbody>
                    {(t.attachments ?? []).map((a: any) => (
                      <tr key={a.id}>
                        <td>{a.name}{a.changed_since_sent && <div><Badge tone="warn">Changed since sent</Badge></div>}</td>
                        <td>{a.revision || "—"}</td>
                        <td className="num">{fmtSize(a.size)}</td>
                        <td className="font-mono text-[11px]" title={a.sha256}>{a.sha256 ? a.sha256.slice(0, 12) + "…" : "—"}</td>
                        <td>{a.has_access ? (a.can_download ? <Badge tone="ok">Download</Badge> : <Badge>View only</Badge>) : <Badge tone="danger">No access</Badge>}</td>
                        <td className="whitespace-nowrap space-x-1">
                          {a.has_access && <Link to={`/files?file=${a.file_id}`} className="inline-flex items-center gap-1 text-[12px] hover:underline"><FolderOpen size={12} />Open</Link>}
                          {a.can_download && <Button size="sm" variant="ghost" icon={<Download size={12} />} onClick={() => download(`/files/${a.file_id}/download`)}>Download</Button>}
                          {!a.can_download && !isSender && <Button size="sm" onClick={() => setReqFile(a)}>Request access</Button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-3 py-2 text-[11px] text-muted border-t border-line">
                Attachments reference files in project storage. “Changed since sent” means the source file’s checksum no longer matches the state that was sent.
              </div>
            </Panel>
            <Panel title="Recipients" pad={false}>
              <table className="ds">
                <thead><tr><th>Recipient</th><th /><th>Read</th><th>Acknowledged</th></tr></thead>
                <tbody>
                  {(t.recipients ?? []).map((r: any) => (
                    <tr key={r.id}>
                      <td>{r.user?.name}<div className="text-[11px] text-muted">{r.user?.designation}</div></td>
                      <td className="uppercase text-[10.5px] text-muted">{r.kind}</td>
                      <td className="num">{r.read_at ? fmtDateTime(r.read_at) : <span className="text-muted">Unread</span>}</td>
                      <td className="num">{r.acknowledged_at ? <span className="text-ok">{fmtDateTime(r.acknowledged_at)}</span>
                        : t.ack_required ? <span className="text-warn">Pending</span> : <span className="text-muted">Not required</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          </div>
          <Panel title="Details">
            <KV items={[
              ["From", t.sender?.name],
              ["Project", t.project ? <Link className="hover:underline" to={`/projects/${t.project.id}`}>{t.project.code} · {t.project.name}</Link> : "—"],
              ["Purpose", titleCase(t.purpose)],
              ["Priority", titleCase(t.priority)],
              ["Sent", fmtDateTime(t.sent_at)],
              ["Due / expires", fmtDate(t.expires_on)],
              ["Acknowledgment", t.ack_required ? "Required" : "Not required"],
              ...(mine ? [["Your receipt", mine.acknowledged_at ? `Acknowledged ${fmtDateTime(mine.acknowledged_at)}` : "Not yet acknowledged"] as [string, string]] : []),
            ]} />
          </Panel>
        </div>
      </Page>
      <Modal open={!!reqFile} onClose={() => setReqFile(null)} title={`Request access — ${reqFile?.name ?? ""}`}>
        {reqFile && <RequestAccessForm fileId={reqFile.file_id} onDone={() => setReqFile(null)} />}
      </Modal>
    </>
  );
}
