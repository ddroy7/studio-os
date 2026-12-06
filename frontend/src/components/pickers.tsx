import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { FileText, X } from "lucide-react";
import { get, qs } from "../services/api";
import { Input, Select, cx, fmtSize } from "./ui";

export type UserLite = { id: number; name: string; designation: string; role: string; department_id: number | null };
export type ProjectLite = { id: number; code: string; name: string; status: string };

export const useUsers = () => useQuery({ queryKey: ["users-directory"], queryFn: () => get<UserLite[]>("/users/directory"), staleTime: 60_000 });
export const useProjectsBrief = () => useQuery({ queryKey: ["projects-brief"], queryFn: () => get<ProjectLite[]>("/projects-brief"), staleTime: 30_000 });
export const useMeta = () => useQuery({ queryKey: ["meta"], queryFn: () => get<any>("/meta"), staleTime: Infinity });

export function UserSelect({ value, onChange, placeholder = "Select person…", exclude = [], filter }: {
  value: number | "" | null; onChange: (v: number | null) => void; placeholder?: string; exclude?: number[];
  filter?: (u: UserLite) => boolean;
}) {
  const { data = [] } = useUsers();
  const opts = data.filter((u) => !exclude.includes(u.id) && (!filter || filter(u)))
    .map((u) => ({ value: u.id, label: `${u.name}${u.designation ? " — " + u.designation : ""}` }));
  return <Select value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} options={opts} placeholder={placeholder} />;
}

export function MultiUserSelect({ value, onChange, placeholder = "Add person…", filter }: {
  value: number[]; onChange: (v: number[]) => void; placeholder?: string; filter?: (u: UserLite) => boolean;
}) {
  const { data = [] } = useUsers();
  const byId = new Map(data.map((u) => [u.id, u]));
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1">
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 border border-line-strong px-1.5 h-6 text-[12px]">
            {byId.get(id)?.name ?? `#${id}`}
            <button type="button" aria-label="Remove" onClick={() => onChange(value.filter((x) => x !== id))}><X size={12} /></button>
          </span>
        ))}
      </div>
      <UserSelect value="" onChange={(v) => v && !value.includes(v) && onChange([...value, v])} placeholder={placeholder}
        exclude={value} filter={filter} />
    </div>
  );
}

export function ProjectSelect({ value, onChange, placeholder = "Select project…", includeClosed = true }: {
  value: number | "" | null; onChange: (v: number | null) => void; placeholder?: string; includeClosed?: boolean;
}) {
  const { data = [] } = useProjectsBrief();
  const opts = data.filter((p) => includeClosed || !["completed", "archived", "cancelled"].includes(p.status))
    .map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }));
  return <Select value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} options={opts} placeholder={placeholder} />;
}

export type FileLite = { id: number; name: string; rel_path: string; size: number; revision: string; category: string; actions?: string[] };

/** Search the files the current user is authorized to see and pick several. */
export function FilePicker({ value, onChange, projectId, requireAction }: {
  value: FileLite[]; onChange: (v: FileLite[]) => void; projectId?: number | null; requireAction?: string;
}) {
  const [q, setQ] = useState("");
  const { data = [], isFetching } = useQuery({
    queryKey: ["file-search", q, projectId],
    queryFn: () => get<FileLite[]>(`/files${qs({ q, project_id: projectId, limit: 30 })}`),
    enabled: q.length >= 2 || !!projectId,
  });
  const chosen = new Set(value.map((f) => f.id));
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="border border-line divide-y divide-line">
          {value.map((f) => (
            <li key={f.id} className="flex items-center gap-2 px-2 py-1 text-[12px]">
              <FileText size={13} className="text-muted" />
              <span className="flex-1 truncate" title={f.rel_path}>{f.name}</span>
              {f.revision && <span className="text-muted">{f.revision}</span>}
              <button type="button" aria-label="Remove file" onClick={() => onChange(value.filter((x) => x.id !== f.id))}><X size={12} /></button>
            </li>
          ))}
        </ul>
      )}
      <Input placeholder="Search authorized files by name…" value={q} onChange={(e) => setQ(e.target.value)} />
      {(q.length >= 2 || projectId) && (
        <div className="max-h-48 overflow-y-auto border border-line">
          {isFetching && <div className="p-2 text-muted text-[12px]">Searching…</div>}
          {data.filter((f) => !chosen.has(f.id)).map((f) => {
            const ok = !requireAction || f.actions?.includes(requireAction);
            return (
              <button type="button" key={f.id} disabled={!ok} onClick={() => onChange([...value, f])}
                className={cx("w-full text-left px-2 py-1 text-[12px] hover:bg-surface flex gap-2", !ok && "opacity-40")}>
                <span className="flex-1 truncate" title={f.rel_path}>{f.name}</span>
                <span className="text-muted">{fmtSize(f.size)}</span>
              </button>
            );
          })}
          {!isFetching && data.length === 0 && <div className="p-2 text-muted text-[12px]">No authorized files found.</div>}
        </div>
      )}
    </div>
  );
}
