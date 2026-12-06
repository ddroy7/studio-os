import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { get, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useMeta } from "../components/pickers";
import { Button, DataTable, ErrorBox, Field, Page, PageHeader, Select, Spinner, titleCase } from "../components/ui";
import { ConsultantFormModal } from "./admin/ClientForm";
import { useNewParam } from "./admin/shared";

export default function Consultants() {
  const { has } = useAuth();
  const nav = useNavigate();
  const meta = useMeta();
  const [category, setCategory] = useState("");
  const [kind, setKind] = useState("");
  const [open, setOpen] = useNewParam();
  const q = useQuery({ queryKey: ["consultants", category], queryFn: () => get<any[]>(`/consultants${qs({ category })}`) });
  const rows = (q.data ?? []).filter((c) => !kind || c.kind === kind);
  return (
    <>
      <PageHeader title="Consultants and Contractors" subtitle="Engineers, contractors, suppliers and other external collaborators"
        actions={has("consultants.manage") && <Button variant="primary" icon={<Plus size={14} />} onClick={() => setOpen(true)}>New</Button>} />
      <Page>
        <div className="flex gap-3 flex-wrap">
          <Field label="Category" className="w-56">
            <Select value={category} onChange={(e) => setCategory(e.target.value)} options={meta.data?.consultant_categories ?? []} placeholder="All categories" />
          </Field>
          <Field label="Type" className="w-40">
            <Select value={kind} onChange={(e) => setKind(e.target.value)} options={["company", "individual"]} placeholder="All" />
          </Field>
        </div>
        <ErrorBox error={q.error} />
        {q.isLoading ? <Spinner /> : (
          <DataTable rows={rows} onRowClick={(r) => nav(`/consultants/${r.id}`)} initialSort={{ key: "name", dir: 1 }} columns={[
            { key: "name", label: "Name", render: (r: any) => <span className="font-medium">{r.name}</span> },
            { key: "category", label: "Category", render: (r: any) => titleCase(r.category) },
            { key: "kind", label: "Type", render: (r: any) => titleCase(r.kind) },
            { key: "contact_person", label: "Contact" },
            { key: "email", label: "Email" },
            { key: "phone", label: "Phone" },
            { key: "expertise", label: "Expertise" },
            { key: "projects", label: "Projects", sort: (r: any) => r.projects?.length ?? 0, render: (r: any) => (r.projects ?? []).map((p: any) => p.code).join(", ") || "—" },
          ]} />
        )}
      </Page>
      <ConsultantFormModal open={open} onClose={() => setOpen(false)} onSaved={(id) => nav(`/consultants/${id}`)} />
    </>
  );
}
