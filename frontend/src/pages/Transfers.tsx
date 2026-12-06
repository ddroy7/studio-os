import { useSearchParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Paperclip, Send } from "lucide-react";
import { get, qs } from "../services/api";
import { Badge, Button, DataTable, ErrorBox, Page, PageHeader, Priority, Spinner, Tabs, fmtDateTime, titleCase,
  type Column } from "../components/ui";
import { ComposeTransfer } from "./files/ComposeTransfer";
import { useAuth } from "../hooks/useAuth";

type Box = "inbox" | "sent" | "drafts" | "pending" | "acknowledged" | "archived";
const BOXES: { key: Box; label: string }[] = [
  { key: "inbox", label: "Inbox" }, { key: "sent", label: "Sent" }, { key: "drafts", label: "Drafts" },
  { key: "pending", label: "Pending acknowledgment" }, { key: "acknowledged", label: "Acknowledged" }, { key: "archived", label: "Archived" },
];

export default function Transfers() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { me } = useAuth();
  const box = (sp.get("box") as Box) || "inbox";
  const compose = sp.get("compose") === "1";
  const fileId = sp.get("file") ? Number(sp.get("file")) : null;
  const projectId = sp.get("project") ? Number(sp.get("project")) : null;
  const q = useQuery({ queryKey: ["transfers", box], queryFn: () => get<any[]>(`/transfers${qs({ box })}`) });
  const pending = useQuery({ queryKey: ["transfers", "pending"], queryFn: () => get<any[]>("/transfers?box=pending") });

  const setParam = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    Object.entries(patch).forEach(([k, v]) => (v === null ? n.delete(k) : n.set(k, v)));
    setSp(n);
  };
  const outgoing = box === "sent" || box === "drafts";
  const columns: Column<any>[] = [
    { key: "subject", label: "Subject", render: (t) => {
      const unread = !outgoing && t.my_receipt && !t.my_receipt.read_at;
      return <span className={unread ? "font-semibold" : ""}>{t.subject}{unread && <span className="sr-only"> (unread)</span>}</span>;
    } },
    outgoing
      ? { key: "to", label: "To", sort: (t) => t.recipients?.[0]?.user?.name ?? "", render: (t) => (t.recipients ?? []).map((r: any) => r.user?.name).join(", ") || "—" }
      : { key: "from", label: "From", sort: (t) => t.sender?.name ?? "", render: (t) => t.sender?.name ?? "—" },
    { key: "project", label: "Project", sort: (t) => t.project?.code ?? "", render: (t) => t.project?.code ?? "—" },
    { key: "purpose", label: "Purpose", render: (t) => titleCase(t.purpose) },
    { key: "attachment_count", label: "Files", className: "num", render: (t) => <span className="inline-flex items-center gap-1"><Paperclip size={11} />{t.attachment_count}</span> },
    { key: "priority", label: "Priority", render: (t) => <Priority value={t.priority} /> },
    { key: "sent_at", label: box === "drafts" ? "Updated" : "Sent", className: "num whitespace-nowrap", sort: (t) => t.sent_at ?? t.updated_at,
      render: (t) => fmtDateTime(t.sent_at ?? t.updated_at) },
    { key: "state", label: "Status", sort: (t) => ackState(t, me?.user.id), render: (t) => {
      if (t.status === "draft") return <Badge>Draft</Badge>;
      if (outgoing) {
        const rc = t.recipients ?? [];
        const acked = rc.filter((r: any) => r.acknowledged_at).length;
        return t.ack_required ? <Badge tone={acked === rc.length ? "ok" : "warn"}>{acked}/{rc.length} ack</Badge> : <Badge tone="info">Sent</Badge>;
      }
      if (t.my_receipt?.acknowledged_at) return <Badge tone="ok">Acknowledged</Badge>;
      return t.ack_required ? <Badge tone="warn">Ack required</Badge> : <Badge>Received</Badge>;
    } },
  ];
  return (
    <>
      <PageHeader title="File transfers" subtitle="Send authorized project files to colleagues and track acknowledgment."
        actions={<Button variant="primary" icon={<Send size={13} />} onClick={() => setParam({ compose: "1" })}>Send files</Button>} />
      <Page>
        <Tabs tabs={BOXES.map((b) => ({ ...b, count: b.key === "pending" ? pending.data?.length : b.key === box ? q.data?.length : undefined }))}
          value={box} onChange={(k) => setParam({ box: k === "inbox" ? null : k })} />
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : (
          <DataTable rows={q.data ?? []} columns={columns} onRowClick={(t) => nav(`/transfers/${t.id}`)}
            empty={box === "drafts" ? "No drafts." : box === "pending" ? "Nothing awaiting your acknowledgment." : "No transfers."} />
        )}
      </Page>
      <ComposeTransfer open={compose} initialFileId={fileId} initialProjectId={projectId}
        onClose={() => setParam({ compose: null, file: null, project: null })} />
    </>
  );
}

function ackState(t: any, uid?: number) {
  if (t.status === "draft") return 0;
  if (t.sender?.id === uid) return 1;
  return t.my_receipt?.acknowledged_at ? 3 : 2;
}
