import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, del, errMsg, get, patch, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useLiveEvent } from "../hooks/useLive";
import {
  Avatar, Badge, Button, Checkbox, ErrorBox, Field, Input, KV, Modal, Page, PageHeader, Panel, Priority, Progress, Select,
  Spinner, Status, Textarea, fmtDate, fmtDateTime, fmtSize, titleCase,
} from "../components/ui";
import { FilePicker, MultiUserSelect, UserSelect, type FileLite } from "../components/pickers";
import { FileLink, TaskTable, useAct } from "./project/shared";

const REVIEW_TONE: Record<string, string> = { submission: "warn", revision_required: "danger", approved: "ok", reassigned: "muted" };

export default function TaskDetail() {
  const { id } = useParams();
  const tid = Number(id);
  const { me } = useAuth();
  const qc = useQueryClient();
  const { data: t, isLoading, error } = useQuery({ queryKey: ["task", tid], queryFn: () => get<any>(`/tasks/${tid}`) });
  useLiveEvent("notification", (m) => { if (m.link === `/tasks/${tid}`) qc.invalidateQueries({ queryKey: ["task", tid] }); });
  const [conflict, setConflict] = useState<string>("");
  const [modal, setModal] = useState<"" | "submit" | "revision" | "approve" | "reassign" | "edit" | "attach">("");
  const inv = [["task", tid], ["tasks"], ["dashboard"], ["project"]];
  const onErr = (e: unknown) => { if (e instanceof ApiError && e.status === 409) setConflict(errMsg(e)); };
  const act = (path: string, ok: string) => useAct((body: any = {}) => post(`/tasks/${tid}/${path}`, body),
    { ok, invalidate: inv, onDone: () => { setModal(""); setConflict(""); }, onError: onErr });
  const start = act("start", "Task started");
  const submit = act("submit", "Submitted for review");
  const revise = act("request-revision", "Revision requested");
  const approve = act("approve", "Task approved");
  const update = useAct((body: any) => patch(`/tasks/${tid}`, body), { ok: "Task updated", invalidate: inv, onError: onErr });

  if (isLoading) return <><PageHeader title="Task" /><Page><Spinner /></Page></>;
  if (error || !t) return <><PageHeader title="Task" crumbs={[{ label: "Tasks", to: "/my-tasks" }]} /><Page><ErrorBox error={error ?? "Not found"} /></Page></>;

  const perm = t.permissions ?? {};
  const s = t.status as string;
  const lastSubmission = [...(t.reviews ?? [])].reverse().find((r: any) => r.kind === "submission");
  const busy = start.isPending || submit.isPending || revise.isPending || approve.isPending || update.isPending;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Tasks", to: "/my-tasks" }, ...(t.project ? [{ label: t.project.code, to: `/projects/${t.project.id}?tab=tasks` }] : []), { label: `#${t.id}` }]}
        title={<span className="flex items-center gap-2 flex-wrap">{t.title} <Status value={s} /> <Priority value={t.priority} />{t.overdue && <Badge tone="danger">Overdue</Badge>}</span>}
        subtitle={t.project ? `${t.project.code} · ${t.project.name}` : undefined}
        actions={<>
          {perm.work && ["todo", "blocked", "revision_required"].includes(s) && <Button variant="primary" disabled={busy} onClick={() => start.mutate({})}>Start work</Button>}
          {perm.work && ["todo", "in_progress", "revision_required", "blocked"].includes(s) && <Button variant={s === "in_progress" ? "primary" : "default"} disabled={busy} onClick={() => setModal("submit")}>Submit for review</Button>}
          {perm.work && s === "in_progress" && <Button disabled={busy} onClick={() => update.mutate({ status: "blocked" })}>Mark blocked</Button>}
          {perm.review && s === "submitted" && <>
            <Button variant="primary" disabled={busy} onClick={() => setModal("approve")}>Approve</Button>
            <Button variant="danger" disabled={busy} onClick={() => setModal("revision")}>Request revision</Button>
          </>}
          {perm.edit && <>
            <Button onClick={() => setModal("edit")}>Edit</Button>
            <Button onClick={() => setModal("reassign")}>Reassign</Button>
            {!["completed", "approved", "cancelled"].includes(s) && (
              <Button variant="ghost" disabled={busy} onClick={() => confirm("Cancel this task?") && update.mutate({ status: "cancelled" })}>Cancel task</Button>
            )}
          </>}
        </>}
      />
      <Page>
        {conflict && (
          <div className="border border-danger text-danger px-3 py-2 text-[12.5px] flex justify-between gap-2" role="alert">
            <span><strong>Conflict:</strong> {conflict}</span>
            <button className="underline" onClick={() => setConflict("")}>Dismiss</button>
          </div>
        )}
        <div className="grid lg:grid-cols-[1fr_340px] gap-5 items-start">
          <div className="space-y-5 min-w-0">
            <Panel title="Description">
              {t.description ? <p className="whitespace-pre-wrap text-[13px]">{t.description}</p> : <span className="text-muted text-[12px]">No description.</span>}
            </Panel>
            <Checklist t={t} canEdit={perm.edit || perm.work} onSave={(checklist) => update.mutate({ checklist })} />
            <Panel title="Attachments" actions={(perm.edit || perm.work) && <Button size="sm" onClick={() => setModal("attach")}>Attach files</Button>}>
              {(t.attachments ?? []).length ? (
                <table className="ds"><thead><tr><th>File</th><th>Rev</th><th>Size</th><th>Status</th><th /></tr></thead><tbody>
                  {t.attachments.map((a: any) => (
                    <tr key={a.id}>
                      <td>{a.name === "(restricted file)" ? <span className="text-muted">{a.name}</span> : <FileLink id={a.file_id} name={a.name} />}</td>
                      <td className="num">{a.revision || "—"}</td>
                      <td className="num">{fmtSize(a.size)}</td>
                      <td><Status value={a.status} /></td>
                      <td className="text-right">{perm.edit && <DetachButton tid={tid} aid={a.id} />}</td>
                    </tr>
                  ))}
                </tbody></table>
              ) : <span className="text-muted text-[12px]">No files attached.</span>}
            </Panel>
            <Panel title="Review history">
              {(t.reviews ?? []).length ? (
                <ol className="space-y-2">
                  {t.reviews.map((r: any) => (
                    <li key={r.id} className="border-l-2 border-line-strong pl-3 text-[12.5px]">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge tone={REVIEW_TONE[r.kind]}>{titleCase(r.kind)}</Badge>
                        <span className="font-medium">{r.user?.name}</span>
                        <span className="text-muted">{fmtDateTime(r.created_at)}</span>
                      </div>
                      {r.comments && <p className="mt-1 whitespace-pre-wrap">{r.comments}</p>}
                      {r.file_version && (
                        <div className="mt-1 text-[11.5px] text-muted">
                          File version v{r.file_version.version_no} · {r.file_version.name}
                          <span className="font-mono ml-1" title={r.file_version.sha256}>sha256 {String(r.file_version.sha256).slice(0, 12)}…</span>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              ) : <span className="text-muted text-[12px]">No submissions yet.</span>}
            </Panel>
            <Comments t={t} />
          </div>
          <div className="space-y-5">
            <Panel title="Details">
              <KV items={[
                ["Project", t.project ? <Link to={`/projects/${t.project.id}`} className="underline">{t.project.code}</Link> : "—"],
                ["Assignees", (t.assignees ?? []).map((a: any) => a.name).join(", ") || "—"],
                ["Reviewer", t.reviewer?.name ?? "—"],
                ["Assigned by", t.assigned_by_user?.name ?? "—"],
                ["Start", fmtDate(t.start_date)],
                ["Due", <span className={t.overdue ? "text-danger font-semibold" : ""}>{fmtDate(t.deadline)}</span>],
                ["Estimate", t.estimated_hours != null ? `${t.estimated_hours} h` : "—"],
                ["Logged", `${t.actual_hours ?? 0} h`],
                ["Recurrence", t.recurrence ? titleCase(t.recurrence) : "—"],
                ["Source", t.source || "—"],
                ["Completed", fmtDateTime(t.completed_at)],
              ]} />
              <div className="mt-3">
                <div className="label-caps mb-1">Progress {t.progress}%</div>
                <Progress value={t.progress} />
                {(perm.work || perm.edit) && !["approved", "completed", "cancelled"].includes(s) && (
                  <input type="range" min={0} max={100} step={5} defaultValue={t.progress} aria-label="Progress"
                    className="w-full mt-2 accent-[var(--ds-text)]"
                    onMouseUp={(e) => update.mutate({ progress: Number((e.target as HTMLInputElement).value) })}
                    onKeyUp={(e) => e.key.startsWith("Arrow") && update.mutate({ progress: Number((e.target as HTMLInputElement).value) })} />
                )}
              </div>
            </Panel>
            <Panel title="Dependencies">
              {(t.dependencies ?? []).length ? (
                <ul className="space-y-1 text-[12.5px]">
                  {t.dependencies.map((d: any) => (
                    <li key={d.id} className="flex justify-between gap-2"><Link to={`/tasks/${d.id}`} className="hover:underline">{d.title}</Link><Status value={d.status} /></li>
                  ))}
                </ul>
              ) : <span className="text-muted text-[12px]">No dependencies.</span>}
            </Panel>
            <Panel title="Assignment history">
              <ul className="space-y-1.5 text-[12px]">
                {(t.assignment_history ?? []).map((a: any) => (
                  <li key={a.id} className="flex items-start gap-2">
                    <Avatar name={a.user?.name} />
                    <div>
                      <div className={a.active ? "font-medium" : "text-muted line-through"}>{a.user?.name}</div>
                      <div className="text-muted">by {a.by || "—"} · {fmtDateTime(a.assigned_at)}{a.unassigned_at && ` → removed ${fmtDateTime(a.unassigned_at)}`}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
            {(t.subtasks ?? []).length > 0 && <Panel title="Subtasks" pad={false}><TaskTable rows={t.subtasks} compact /></Panel>}
          </div>
        </div>
      </Page>

      <SubmitModal open={modal === "submit"} t={t} busy={submit.isPending} onClose={() => setModal("")}
        onSubmit={(body) => submit.mutate(body)} />
      <CommentModal open={modal === "revision"} title="Request revision" label="What needs to change?" required busy={revise.isPending}
        cta="Request revision" onClose={() => setModal("")} onSubmit={(comments) => revise.mutate({ comments })} />
      <CommentModal open={modal === "approve"} title="Approve task" label="Comment (optional)" busy={approve.isPending} cta="Approve"
        note={lastSubmission?.file_version ? `Approving file version v${lastSubmission.file_version.version_no} (${lastSubmission.file_version.name}). The server verifies the file has not changed since submission.` : undefined}
        onClose={() => setModal("")}
        onSubmit={(comments) => approve.mutate({ comments, ...(lastSubmission?.file_version_id ? { file_version_id: lastSubmission.file_version_id } : {}) })} />
      {modal === "reassign" && <ReassignModal t={t} onClose={() => setModal("")} />}
      {modal === "edit" && <EditModal t={t} onClose={() => setModal("")} />}
      {modal === "attach" && <AttachModal t={t} onClose={() => setModal("")} />}
    </>
  );
}

function DetachButton({ tid, aid }: { tid: number; aid: number }) {
  const m = useAct(() => del(`/tasks/${tid}/attachments/${aid}`),
    { ok: "Attachment removed", invalidate: [["task", tid]] });
  return <Button size="sm" variant="ghost" disabled={m.isPending} onClick={() => confirm("Remove this attachment? The assignees' access through this task ends.") && m.mutate(undefined)}>Remove</Button>;
}

function Checklist({ t, canEdit, onSave }: { t: any; canEdit: boolean; onSave: (c: any[]) => void }) {
  const items: any[] = t.checklist ?? [];
  const [text, setText] = useState("");
  if (!items.length && !canEdit) return null;
  return (
    <Panel title={`Checklist ${items.filter((i) => i.done).length}/${items.length}`}>
      <ul className="space-y-1">
        {items.map((it, i) => (
          <li key={i} className="text-[12.5px]">
            {canEdit ? <Checkbox label={it.text} checked={!!it.done} onChange={(v) => onSave(items.map((x, j) => (j === i ? { ...x, done: v } : x)))} />
              : <span className={it.done ? "line-through text-muted" : ""}>{it.text}</span>}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="flex gap-2 mt-2">
          <Input placeholder="Add checklist item…" value={text} onChange={(e) => setText(e.target.value)} aria-label="New checklist item" />
          <Button disabled={!text.trim()} onClick={() => { onSave([...items, { text: text.trim(), done: false }]); setText(""); }}>Add</Button>
        </div>
      )}
    </Panel>
  );
}

function Comments({ t }: { t: any }) {
  const [body, setBody] = useState("");
  const add = useAct(() => post(`/tasks/${t.id}/comments`, { body }), { invalidate: [["task", t.id]], onDone: () => setBody("") });
  return (
    <Panel title={`Comments ${(t.comments ?? []).length}`}>
      <ul className="space-y-3 mb-3">
        {(t.comments ?? []).map((c: any) => (
          <li key={c.id} className="flex gap-2">
            <Avatar name={c.user?.name} />
            <div className="min-w-0">
              <div className="text-[12px]"><span className="font-medium">{c.user?.name}</span> <span className="text-muted">{fmtDateTime(c.created_at)}</span></div>
              <p className="text-[13px] whitespace-pre-wrap">{c.body}</p>
            </div>
          </li>
        ))}
        {!(t.comments ?? []).length && <li className="text-muted text-[12px]">No comments yet.</li>}
      </ul>
      <Field label="Add comment"><Textarea value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <div className="flex justify-end mt-2"><Button variant="primary" disabled={!body.trim() || add.isPending} onClick={() => add.mutate(undefined)}>Post comment</Button></div>
    </Panel>
  );
}

function SubmitModal({ open, t, busy, onClose, onSubmit }: { open: boolean; t: any; busy: boolean; onClose: () => void; onSubmit: (b: any) => void }) {
  const [comments, setComments] = useState("");
  const [fileId, setFileId] = useState<string>("");
  const [picked, setPicked] = useState<FileLite[]>([]);
  useEffect(() => { if (open) { setComments(""); setFileId(""); setPicked([]); } }, [open]);
  const chosen = picked[0]?.id ?? (fileId ? Number(fileId) : null);
  return (
    <Modal open={open} onClose={onClose} title="Submit for review" footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={busy} onClick={() => onSubmit({ comments, ...(chosen ? { file_id: chosen } : {}) })}>Submit</Button>
    </>}>
      <Field label="Notes for the reviewer"><Textarea value={comments} onChange={(e) => setComments(e.target.value)} /></Field>
      <Field label="Deliverable file" hint="The exact file version (checksum) is recorded with the submission; approval is blocked if it changes afterwards.">
        <Select value={fileId} onChange={(e) => { setFileId(e.target.value); setPicked([]); }} placeholder="No file / choose an attached file"
          options={(t.attachments ?? []).filter((a: any) => a.name !== "(restricted file)").map((a: any) => ({ value: a.file_id, label: a.name }))} />
      </Field>
      {!fileId && <FilePicker value={picked} onChange={(v) => setPicked(v.slice(-1))} projectId={t.project_id} />}
    </Modal>
  );
}

function CommentModal({ open, title, label, cta, required, busy, note, onClose, onSubmit }: {
  open: boolean; title: string; label: string; cta: string; required?: boolean; busy: boolean; note?: string;
  onClose: () => void; onSubmit: (c: string) => void;
}) {
  const [c, setC] = useState("");
  useEffect(() => { if (open) setC(""); }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={busy || (required && !c.trim())} onClick={() => onSubmit(c.trim())}>{cta}</Button>
    </>}>
      {note && <div className="text-[12px] border border-line px-2 py-1.5 bg-surface">{note}</div>}
      <Field label={label}><Textarea value={c} onChange={(e) => setC(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}

function ReassignModal({ t, onClose }: { t: any; onClose: () => void }) {
  const [ids, setIds] = useState<number[]>((t.assignees ?? []).map((a: any) => a.id));
  const [note, setNote] = useState("");
  const m = useAct(() => post(`/tasks/${t.id}/reassign`, { user_ids: ids, note }),
    { ok: "Task reassigned", invalidate: [["task", t.id], ["tasks"]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Reassign task" footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={m.isPending} onClick={() => m.mutate(undefined)}>Save assignment</Button>
    </>}>
      <Field label="Assignees" hint="Previous assignees are kept in the assignment history."><MultiUserSelect value={ids} onChange={setIds} /></Field>
      <Field label="Note"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Modal>
  );
}

function EditModal({ t, onClose }: { t: any; onClose: () => void }) {
  const [f, setF] = useState({
    title: t.title ?? "", description: t.description ?? "", priority: t.priority ?? "normal", start_date: t.start_date ?? "",
    deadline: t.deadline ?? "", estimated_hours: t.estimated_hours ?? "", reviewer_id: t.reviewer_id ?? null,
    recurrence: t.recurrence ?? "", status: t.status, depends_on: (t.dependencies ?? []).map((d: any) => d.id) as number[],
  });
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const { data: siblings = [] } = useQuery({ queryKey: ["tasks", "project-all", t.project_id], queryFn: () => get<any[]>(`/tasks?project_id=${t.project_id}`) });
  const save = useAct(() => patch(`/tasks/${t.id}`, {
    title: f.title, description: f.description, priority: f.priority, start_date: f.start_date || null, deadline: f.deadline || null,
    estimated_hours: f.estimated_hours === "" ? null : Number(f.estimated_hours), reviewer_id: f.reviewer_id,
    recurrence: f.recurrence, depends_on: f.depends_on, ...(f.status !== t.status ? { status: f.status } : {}),
  }), { ok: "Task saved", invalidate: [["task", t.id], ["tasks"]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Edit task" wide footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!f.title.trim() || save.isPending} onClick={() => save.mutate(undefined)}>Save</Button>
    </>}>
      <Field label="Title"><Input value={f.title} onChange={(e) => set("title", e.target.value)} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Priority"><Select value={f.priority} onChange={(e) => set("priority", e.target.value)} options={["low", "normal", "high", "urgent"]} /></Field>
        <Field label="Start"><Input type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} /></Field>
        <Field label="Due"><Input type="date" value={f.deadline} onChange={(e) => set("deadline", e.target.value)} /></Field>
        <Field label="Estimated hours"><Input type="number" min={0} step={0.5} value={f.estimated_hours} onChange={(e) => set("estimated_hours", e.target.value)} /></Field>
        <Field label="Recurrence"><Select value={f.recurrence} onChange={(e) => set("recurrence", e.target.value)} options={["daily", "weekly", "monthly"]} placeholder="None" /></Field>
        <Field label="Status" hint="Approval uses the review workflow.">
          <Select value={f.status} onChange={(e) => set("status", e.target.value)}
            options={["todo", "in_progress", "blocked", "submitted", "revision_required", "completed", "cancelled"].concat(f.status === "approved" ? ["approved"] : [])} />
        </Field>
      </div>
      <Field label="Reviewer"><UserSelect value={f.reviewer_id} onChange={(v) => set("reviewer_id", v)} placeholder="Project manager (default)" /></Field>
      <Field label="Description"><Textarea value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
      <Field label="Depends on" hint="Work cannot start until these tasks are completed or approved.">
        <div className="max-h-40 overflow-y-auto border border-line p-2 space-y-1">
          {siblings.filter((x) => x.id !== t.id).map((x) => (
            <div key={x.id}><Checkbox label={<span className="text-[12.5px]">{x.title} <span className="text-muted">({titleCase(x.status)})</span></span>}
              checked={f.depends_on.includes(x.id)}
              onChange={(v) => set("depends_on", v ? [...f.depends_on, x.id] : f.depends_on.filter((d) => d !== x.id))} /></div>
          ))}
          {siblings.length <= 1 && <div className="text-muted text-[12px]">No other tasks in this project.</div>}
        </div>
      </Field>
    </Modal>
  );
}

function AttachModal({ t, onClose }: { t: any; onClose: () => void }) {
  const [files, setFiles] = useState<FileLite[]>([]);
  const m = useAct(() => post(`/tasks/${t.id}/attachments`, { file_ids: files.map((f) => f.id) }),
    { ok: "Files attached", invalidate: [["task", t.id]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Attach files" footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!files.length || m.isPending} onClick={() => m.mutate(undefined)}>Attach</Button>
    </>}>
      <p className="text-[12px] text-muted">Attaching a file grants the task assignees access to it. You need share rights on the file.</p>
      <FilePicker value={files} onChange={setFiles} projectId={t.project_id} requireAction="share" />
    </Modal>
  );
}

