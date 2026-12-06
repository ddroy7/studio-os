import { useSearchParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Inbox, Paperclip, Send } from "lucide-react";
import { get, qs } from "../services/api";
import { Badge, Button, DataTable, Empty, ErrorBox, Page, PageHeader, Priority, Spinner, Tabs, fmtDateTime, sentence,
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
      return (
        <span className="flex items-center gap-2 min-w-0">
          {unread ? <span className="h-2 w-2 rounded-full bg-ink shrink-0" aria-hidden /> : <span className="w-2 shrink-0" aria-hidden />}
          <span className={unread ? "font-semibold" : ""}>{t.subject}</span>
          {unread && <span className="sr-only"> (unread)</span>}
        </span>
      );
    } },
    outgoing
      ? { key: "to", label: "To", sort: (t) => t.recipients?.[0]?.user?.name ?? "", render: (t) => (t.recipients ?? []).map((r: any) => r.user?.name).join(", ") || "—" }
      : { key: "from", label: "From", sort: (t) => t.sender?.name ?? "", render: (t) => t.sender?.name ?? "—" },
    { key: "project", label: "Project", sort: (t) => t.project?.code ?? "", render: (t) => t.project?.code ?? "—" },
    { key: "purpose", label: "Purpose", render: (t) => sentence(t.purpose) },
    { key: "attachment_count", label: "Files", align: "right", render: (t) => (
      <span className="inline-flex items-center gap-1"><Paperclip size={13} className="text-muted" aria-hidden />{t.attachment_count}<span className="sr-only"> files</span></span>
    ) },
    { key: "priority", label: "Priority", render: (t) => t.priority && t.priority !== "normal" ? <Priority value={t.priority} /> : <span className="text-muted">Normal</span> },
    { key: "sent_at", label: box === "drafts" ? "Updated" : "Sent", className: "num whitespace-nowrap", sort: (t) => t.sent_at ?? t.updated_at,
      render: (t) => fmtDateTime(t.sent_at ?? t.updated_at) },
    { key: "state", label: "Status", sort: (t) => ackState(t, me?.user.id), render: (t) => {
      if (t.status === "draft") return <Badge>Draft</Badge>;
      if (outgoing) {
        const rc = t.recipients ?? [];
        const acked = rc.filter((r: any) => r.acknowledged_at).length;
        return t.ack_required
          ? <Badge tone={acked === rc.length ? "ok" : "warn"}>{acked} of {rc.length} acknowledged</Badge>
          : <Badge tone="info">Sent</Badge>;
      }
      if (t.my_receipt?.acknowledged_at) return <Badge tone="ok">Acknowledged</Badge>;
      return t.ack_required ? <Badge tone="warn">Awaiting your acknowledgment</Badge> : <Badge>Received</Badge>;
    } },
  ];
  const emptyText = box === "drafts" ? "No drafts." : box === "pending" ? "Nothing awaiting your acknowledgment."
    : box === "sent" ? "You have not sent any files yet." : box === "archived" ? "No archived transfers." : "No transfers.";
  return (
    <>
      <PageHeader title="File transfers" subtitle="Send authorized project files to colleagues and track acknowledgment."
        actions={<Button variant="primary" icon={<Send size={15} />} onClick={() => setParam({ compose: "1" })}>Send files</Button>} />
      <Page>
        <Tabs tabs={BOXES.map((b) => ({ ...b, count: b.key === "pending" ? pending.data?.length : b.key === box ? q.data?.length : undefined }))}
          value={box} onChange={(k) => setParam({ box: k === "inbox" ? null : k })} />
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : (q.data ?? []).length === 0 ? (
          <Empty icon={<Inbox size={22} />} action={box === "inbox" || box === "sent" || box === "drafts"
            ? <Button icon={<Send size={15} />} onClick={() => setParam({ compose: "1" })}>Send files</Button> : undefined}>{emptyText}</Empty>
        ) : (
          <DataTable rows={q.data ?? []} columns={columns} onRowClick={(t) => nav(`/transfers/${t.id}`)} caption={`Transfers — ${BOXES.find((b) => b.key === box)?.label}`}
            initialSort={{ key: "sent_at", dir: -1 }} empty={emptyText} />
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
