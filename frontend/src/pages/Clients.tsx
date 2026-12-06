import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { get, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Button, DataTable, ErrorBox, Field, Page, PageHeader, Select, Spinner, Status, fmtDate, titleCase, todayISO } from "../components/ui";
import { ClientFormModal, CLIENT_STATUSES } from "./admin/ClientForm";
import { useNewParam } from "./admin/shared";

export default function Clients() {
  const { has } = useAuth();
  const nav = useNavigate();
  const [status, setStatus] = useState("");
  const [open, setOpen] = useNewParam();
  const q = useQuery({ queryKey: ["clients", status], queryFn: () => get<any[]>(`/clients${qs({ status })}`) });
  const today = todayISO();
  return (
    <>
      <PageHeader title="Clients" subtitle="Client directory — contains private contact details; handle accordingly"
        actions={has("clients.manage") && <Button variant="primary" icon={<Plus size={14} />} onClick={() => setOpen(true)}>New client</Button>} />
      <Page>
        <Field label="Status" className="w-44">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} options={CLIENT_STATUSES} placeholder="All statuses" />
        </Field>
        <ErrorBox error={q.error} />
        {q.isLoading ? <Spinner /> : (
          <DataTable rows={q.data ?? []} onRowClick={(r) => nav(`/clients/${r.id}`)} initialSort={{ key: "name", dir: 1 }} columns={[
            { key: "client_code", label: "Code", className: "num" },
            { key: "name", label: "Name", render: (r: any) => <span className="font-medium">{r.name}</span> },
            { key: "kind", label: "Type", render: (r: any) => titleCase(r.kind) },
            { key: "contact_person", label: "Contact" },
            { key: "email", label: "Email" },
            { key: "phone", label: "Phone" },
            { key: "projects", label: "Projects", sort: (r: any) => r.projects?.length ?? 0, render: (r: any) => (r.projects ?? []).map((p: any) => p.code).join(", ") || "—" },
            { key: "follow_up_date", label: "Follow-up", render: (r: any) => r.follow_up_date
              ? <span className={r.follow_up_date < today ? "text-danger" : ""}>{fmtDate(r.follow_up_date)}</span> : "—" },
            { key: "status", label: "Status", render: (r: any) => <Status value={r.status} /> },
          ]} />
        )}
      </Page>
      <ClientFormModal open={open} onClose={() => setOpen(false)} onSaved={(id) => nav(`/clients/${id}`)} />
    </>
  );
}
