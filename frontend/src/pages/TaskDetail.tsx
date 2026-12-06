import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, del, errMsg, get, patch, post } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useLiveEvent } from "../hooks/useLive";
import { AlertTriangle, Ban, Check, OctagonAlert, Paperclip, Pencil, Play, RotateCcw, Send, Trash2, UserRoundCog, X } from "lucide-react";
import {
  Avatar, Badge, Button, Checkbox, Empty, ErrorBox, Field, IconButton, Input, KV, Modal, Page, PageHeader, Panel, Priority, Progress, Select,
  Spinner, Status, Textarea, cx, fmtDate, fmtDateTime, fmtSize, sentence, todayISO,
} from "../components/ui";
import { FilePicker, MultiUserSelect, type FileLite } from "../components/pickers";
import { FileLink, TaskTable, useAct } from "./project/shared";
import { UserSearchSelect, focusFirstInvalid } from "./admin/shared";

const REVIEW_TONE: Record<string, string> = { submission: "warn", revision_required: "danger", approved: "ok", reassigned: "muted" };
const REVIEW_LABEL: Record<string, string> = { submission: "Submitted for review", revision_required: "Revision requested", approved: "Approved", reassigned: "Reassigned" };
const TASK_STATUS_LABEL: Record<string, string> = {
  todo: "To do", in_progress: "In progress", blocked: "Blocked", submitted: "Submitted for review",
  revision_required: "Revision required", approved: "Approved", completed: "Completed", cancelled: "Cancelled",
};
const daysLate = (deadline?: string | null) =>
  deadline ? Math.round((new Date(todayISO() + "T00:00:00").getTime() - new Date(deadline + "T00:00:00").getTime()) / 86400000) : 0;

/** Small labelled fact used in the task summary strip. */
const Fact = ({ label, children, className }: { label: string; children: ReactNode; className?: string }) => (
  <div className={cx("min-w-0 px-4 py-3", className)}>
    <div className="text-[12.5px] text-muted mb-1">{label}</div>
    <div className="text-[14px] min-w-0">{children}</div>
  </div>
);

export default function TaskDetail() {
  const { id } = useParams();
  const tid = Number(id);
  const { me } = useAuth();
  const qc = useQueryClient();
  const { data: t, isLoading, error } = useQuery({ queryKey: ["task", tid], queryFn: () => get<any>(`/tasks/${tid}`) });
  useLiveEvent("notification", (m) => { if (m.link === `/tasks/${tid}`) qc.invalidateQueries({ queryKey: ["task", tid] }); });
  const [conflict, setConflict] = useState<string>("");
  const [modal, setModal] = useState<"" | "submit" | "revision" | "approve" | "reassign" | "edit" | "attach">("");
  const [progressDraft, setProgressDraft] = useState<number | null>(null);
  useEffect(() => setProgressDraft(null), [t?.progress]);
  const inv = [["task", tid], ["tasks"], ["dashboard"], ["project"]];
  const onErr = (e: unknown) => { if (e instanceof ApiError && e.status === 409) setConflict(errMsg(e)); };
  const act = (path: string, ok: string) => useAct((body: any = {}) => post(`/tasks/${tid}/${path}`, body),
    { ok, invalidate: inv, onDone: () => { setModal(""); setConflict(""); }, onError: onErr });
  const start = act("start", "Task started");
  const submit = act("submit", "Submitted for review");
  const revise = act("request-revision", "Revision requested");
  const approve = act("approve", "Task approved");
  const update = useAct((body: any) => patch(`/tasks/${tid}`, body), { ok: "Task updated", invalidate: inv, onError: onErr });

  if (isLoading) return <><PageHeader title="Task" crumbs={[{ label: "Tasks", to: "/my-tasks" }]} /><Page><Spinner /></Page></>;
  if (error || !t) return <><PageHeader title="Task" crumbs={[{ label: "Tasks", to: "/my-tasks" }]} /><Page><ErrorBox error={error ?? "Not found"} /></Page></>;

  const perm = t.permissions ?? {};
  const s = t.status as string;
  const lastSubmission = [...(t.reviews ?? [])].reverse().find((r: any) => r.kind === "submission");
  const lastRevision = [...(t.reviews ?? [])].reverse().find((r: any) => r.kind === "revision_required");
  const busy = start.isPending || submit.isPending || revise.isPending || approve.isPending || update.isPending;
  const updating = (k: string, v: string) => update.isPending && (update.variables as any)?.[k] === v;
  const closed = ["approved", "completed", "cancelled"].includes(s);
  const late = t.overdue ? daysLate(t.deadline) : 0;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Tasks", to: "/my-tasks" }, ...(t.project ? [{ label: t.project.code, to: `/projects/${t.project.id}?tab=tasks` }] : []), { label: `#${t.id}` }]}
        title={t.title}
        subtitle={t.project ? <span><Link to={`/projects/${t.project.id}`} className="hover:underline num">{t.project.code}</Link> · {t.project.name}</span> : undefined}
        actions={<>
          {perm.work && ["todo", "blocked", "revision_required"].includes(s) && <Button variant="primary" icon={<Play size={14} />} loading={start.isPending} disabled={busy} onClick={() => start.mutate({})}>
            {s === "revision_required" ? "Start revision" : "Start work"}</Button>}
          {perm.work && ["todo", "in_progress", "revision_required", "blocked"].includes(s) && <Button variant={s === "in_progress" ? "primary" : "default"} icon={<Send size={14} />} disabled={busy} onClick={() => setModal("submit")}>Submit for review</Button>}
          {perm.work && s === "in_progress" && <Button icon={<OctagonAlert size={14} />} loading={updating("status", "blocked")} disabled={busy} onClick={() => update.mutate({ status: "blocked" })}>Mark blocked</Button>}
          {perm.review && s === "submitted" && <>
            <Button variant="primary" icon={<Check size={14} />} disabled={busy} onClick={() => setModal("approve")}>Approve</Button>
            <Button variant="danger" icon={<RotateCcw size={14} />} disabled={busy} onClick={() => setModal("revision")}>Request revision</Button>
          </>}
          {perm.edit && <>
            <Button icon={<Pencil size={14} />} onClick={() => setModal("edit")}>Edit</Button>
            <Button icon={<UserRoundCog size={14} />} onClick={() => setModal("reassign")}>Reassign</Button>
            {!closed && (
              <Button variant="ghost" icon={<Ban size={14} />} loading={updating("status", "cancelled")} disabled={busy} onClick={() => confirm("Cancel this task?") && update.mutate({ status: "cancelled" })}>Cancel task</Button>
            )}
          </>}
        </>}
      />
      <Page>
        {conflict && (
          <div className="border border-danger/40 bg-danger-bg text-danger rounded-sm px-3 py-2 text-[13px] flex items-start justify-between gap-3" role="alert">
            <span className="flex items-start gap-2"><OctagonAlert size={15} className="mt-0.5 shrink-0" aria-hidden /><span><strong>Conflict:</strong> {conflict}</span></span>
            <IconButton label="Dismiss" tipPos="left" className="h-7 w-7 shrink-0" onClick={() => setConflict("")}><X size={14} /></IconButton>
          </div>
        )}
        {s === "revision_required" && lastRevision && (
          <div className="border border-danger/40 bg-danger-bg rounded-sm px-4 py-3 text-[13.5px]" role="status">
            <div className="flex items-center gap-2 font-semibold text-danger"><RotateCcw size={15} aria-hidden />Revision requested by {lastRevision.user?.name ?? "the reviewer"}
              <span className="font-normal text-muted text-[12.5px]">{fmtDateTime(lastRevision.created_at)}</span></div>
            {lastRevision.comments && <p className="mt-1 whitespace-pre-wrap">{lastRevision.comments}</p>}
          </div>
        )}
        <section aria-label="Task summary" className="border border-line rounded-sm bg-line grid gap-px grid-cols-2 md:grid-cols-3 xl:grid-cols-6 overflow-hidden [&>*]:bg-bg">
          <Fact label="Status"><Status value={s} /></Fact>
          <Fact label="Priority">{t.priority && t.priority !== "normal" ? <Priority value={t.priority} /> : <span>Normal</span>}</Fact>
          <Fact label="Deadline">
            {t.deadline ? <span className={cx("num", t.overdue && "text-danger font-medium")}>{fmtDate(t.deadline)}</span> : <span className="text-muted">No deadline</span>}
            {t.overdue && <span className="flex items-center gap-1 text-[12.5px] text-danger mt-0.5"><AlertTriangle size={12} aria-hidden />Overdue{late > 0 ? ` by ${late} day${late === 1 ? "" : "s"}` : ""}</span>}
          </Fact>
          <Fact label="Progress"><Progress value={t.progress ?? 0} showValue tone="auto" overdue={t.overdue} label="Task progress" /></Fact>
          <Fact label="Assignees">
            {(t.assignees ?? []).length ? <span className="flex items-center gap-2 min-w-0">
              <span className="flex -space-x-1.5 shrink-0" aria-hidden>{t.assignees.slice(0, 3).map((a: any) => <Avatar key={a.id} name={a.name} size={22} />)}</span>
              <span className="truncate">{t.assignees.map((a: any) => a.name).join(", ")}</span></span> : <span className="text-muted">Unassigned</span>}
          </Fact>
          <Fact label="Reviewer">{t.reviewer?.name ?? <span className="text-muted">Project manager</span>}</Fact>
        </section>
        <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
          <div className="space-y-6 min-w-0">
            <Panel title="Description">
              {t.description ? <p className="whitespace-pre-wrap text-[14px]">{t.description}</p> : <span className="text-muted text-[13px]">No description.</span>}
            </Panel>
            <Checklist t={t} canEdit={perm.edit || perm.work} saving={update.isPending && (update.variables as any)?.checklist != null} onSave={(checklist) => update.mutate({ checklist })} />
            <Panel title="Attachments" subtitle={(t.attachments ?? []).length ? <span className="num">{t.attachments.length} {t.attachments.length === 1 ? "file" : "files"}</span> : undefined}
              pad={!(t.attachments ?? []).length}
              actions={(perm.edit || perm.work) && <Button size="sm" icon={<Paperclip size={13} />} onClick={() => setModal("attach")}>Attach files</Button>}>
              {(t.attachments ?? []).length ? (
                <div className="overflow-x-auto">
                  <table className="ds"><thead><tr><th>File</th><th>Revision</th><th className="text-right">Size</th><th>Status</th>{perm.edit && <th className="text-right">Actions</th>}</tr></thead><tbody>
                    {t.attachments.map((a: any) => (
                      <tr key={a.id}>
                        <td className="min-w-[180px]">{a.name === "(restricted file)" ? <span className="text-muted">Restricted file</span> : <FileLink id={a.file_id} name={a.name} />}</td>
                        <td className="num">{a.revision || "—"}</td>
                        <td className="num text-right whitespace-nowrap">{fmtSize(a.size)}</td>
                        <td><Status value={a.status} /></td>
                        {perm.edit && <td className="text-right"><DetachButton tid={tid} aid={a.id} name={a.name} /></td>}
                      </tr>
                    ))}
                  </tbody></table>
                </div>
              ) : <span className="text-muted text-[13px]">No files attached.</span>}
            </Panel>
            <Panel title="Review history">
              {(t.reviews ?? []).length ? (
                <ol className="space-y-3">
                  {t.reviews.map((r: any) => (
                    <li key={r.id} className="border-l-2 border-line-strong pl-3 text-[13.5px]">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge tone={REVIEW_TONE[r.kind]}>{REVIEW_LABEL[r.kind] ?? sentence(r.kind)}</Badge>
                        <span className="font-medium">{r.user?.name}</span>
                        <span className="text-muted text-[12.5px]">{fmtDateTime(r.created_at)}</span>
                      </div>
                      {r.comments && <p className="mt-1 whitespace-pre-wrap">{r.comments}</p>}
                      {r.file_version && (
                        <div className="mt-1 text-[12.5px] text-muted">
                          File version v{r.file_version.version_no} · {r.file_version.name}
                          <span className="font-mono ml-1" title={r.file_version.sha256}>sha256 {String(r.file_version.sha256).slice(0, 12)}…</span>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              ) : <span className="text-muted text-[13px]">No submissions yet.</span>}
            </Panel>
            <Comments t={t} />
          </div>
          <div className="space-y-6 min-w-0">
            <Panel title="Details">
              <KV items={[
                ["Project", t.project ? <Link to={`/projects/${t.project.id}`} className="underline num">{t.project.code}</Link> : "—"],
                ["Assigned by", t.assigned_by_user?.name ?? "—"],
                ["Start", fmtDate(t.start_date)],
                ["Deadline", <span className={t.overdue ? "text-danger font-medium num" : "num"}>{fmtDate(t.deadline)}{t.overdue && " (overdue)"}</span>],
                ["Estimate", <span className="num">{t.estimated_hours != null ? `${t.estimated_hours} h` : "—"}</span>],
                ["Logged", <span className="num">{t.actual_hours ?? 0} h</span>],
                ["Recurrence", t.recurrence ? sentence(t.recurrence) : "—"],
                ["Source", t.source || "—"],
                ["Completed", fmtDateTime(t.completed_at)],
              ]} />
              {(perm.work || perm.edit) && !closed && (
                <div className="mt-4 pt-3 border-t border-line">
                  <label className="block">
                    <span className="flex items-center justify-between text-[13px] font-medium mb-1">
                      Update progress
                      <span className="text-muted font-normal num inline-flex items-center gap-1">
                        {update.isPending && (update.variables as any)?.progress != null && <span className="text-[12px]">Saving…</span>}
                        {progressDraft ?? t.progress ?? 0}%
                      </span>
                    </span>
                    <input type="range" min={0} max={100} step={5} value={progressDraft ?? t.progress ?? 0}
                      className="w-full accent-[var(--ds-text)] h-6" disabled={update.isPending}
                      onChange={(e) => setProgressDraft(Number(e.target.value))}
                      onMouseUp={(e) => update.mutate({ progress: Number((e.target as HTMLInputElement).value) })}
                      onTouchEnd={(e) => update.mutate({ progress: Number((e.target as HTMLInputElement).value) })}
                      onKeyUp={(e) => (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End" || e.key.startsWith("Page")) && update.mutate({ progress: Number((e.target as HTMLInputElement).value) })} />
                  </label>
                </div>
              )}
            </Panel>
            <Panel title="Dependencies" subtitle={(t.dependencies ?? []).length ? "Work can start once these are approved or completed" : undefined}>
              {(t.dependencies ?? []).length ? (
                <ul className="space-y-2 text-[13.5px]">
                  {t.dependencies.map((d: any) => (
                    <li key={d.id} className="flex justify-between items-center gap-2"><Link to={`/tasks/${d.id}`} className="hover:underline min-w-0 truncate">{d.title}</Link><Status value={d.status} /></li>
                  ))}
                </ul>
              ) : <span className="text-muted text-[13px]">No dependencies.</span>}
            </Panel>
            <Panel title="Assignment history">
              <ul className="space-y-2.5 text-[13px]">
                {(t.assignment_history ?? []).map((a: any) => (
                  <li key={a.id} className="flex items-start gap-2">
                    <Avatar name={a.user?.name} />
                    <div className="min-w-0">
                      <div className={a.active ? "font-medium" : "text-muted line-through"}>{a.user?.name}{!a.active && <span className="sr-only"> (removed)</span>}</div>
                      <div className="text-muted text-[12.5px]">By {a.by || "—"} · {fmtDateTime(a.assigned_at)}{a.unassigned_at && ` → removed ${fmtDateTime(a.unassigned_at)}`}</div>
                    </div>
                  </li>
                ))}
                {!(t.assignment_history ?? []).length && <li className="text-muted">No assignment history.</li>}
              </ul>
            </Panel>
            {(t.subtasks ?? []).length > 0 && <Panel title="Subtasks" subtitle={<span className="num">{t.subtasks.length}</span>} pad={false}><TaskTable rows={t.subtasks} compact /></Panel>}
          </div>
        </div>
      </Page>

      <SubmitModal open={modal === "submit"} t={t} busy={submit.isPending} onClose={() => setModal("")}
        onSubmit={(body) => submit.mutate(body)} />
      <CommentModal open={modal === "revision"} title="Request revision" label="What needs to change?" required danger busy={revise.isPending}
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

function DetachButton({ tid, aid, name }: { tid: number; aid: number; name: string }) {
  const m = useAct(() => del(`/tasks/${tid}/attachments/${aid}`),
    { ok: "Attachment removed", invalidate: [["task", tid]] });
  return <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} loading={m.isPending} aria-label={`Remove attachment ${name}`}
    onClick={() => confirm("Remove this attachment? The assignees' access through this task ends.") && m.mutate(undefined)}>Remove</Button>;
}

function Checklist({ t, canEdit, onSave, saving }: { t: any; canEdit: boolean; onSave: (c: any[]) => void; saving?: boolean }) {
  const items: any[] = t.checklist ?? [];
  const [text, setText] = useState("");
  if (!items.length && !canEdit) return null;
  const done = items.filter((i) => i.done).length;
  const add = () => { if (!text.trim() || saving) return; onSave([...items, { text: text.trim(), done: false }]); setText(""); };
  return (
    <Panel title="Checklist" subtitle={items.length ? <span className="num">{done} of {items.length} done</span> : undefined}>
      {items.length > 0 && <Progress value={(done / items.length) * 100} className="mb-3" label="Checklist completion" />}
      <ul className="space-y-1">
        {items.map((it, i) => (
          <li key={i} className="text-[14px]">
            {canEdit ? <Checkbox label={<span className={it.done ? "line-through text-muted" : ""}>{it.text}</span>} checked={!!it.done} disabled={saving}
              onChange={(v) => onSave(items.map((x, j) => (j === i ? { ...x, done: v } : x)))} />
              : <span className={cx("inline-flex items-center gap-2", it.done && "line-through text-muted")}>{it.done ? <Check size={14} aria-hidden /> : <span className="w-3.5" />}{it.text}<span className="sr-only">{it.done ? " (done)" : " (open)"}</span></span>}
          </li>
        ))}
      </ul>
      {canEdit && (
        <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <Input placeholder="Add checklist item…" value={text} onChange={(e) => setText(e.target.value)} aria-label="New checklist item" />
          <Button type="submit" disabled={!text.trim()} loading={saving}>Add</Button>
        </form>
      )}
    </Panel>
  );
}

function Comments({ t }: { t: any }) {
  const [body, setBody] = useState("");
  const add = useAct(() => post(`/tasks/${t.id}/comments`, { body }), { invalidate: [["task", t.id]], onDone: () => setBody("") });
  const n = (t.comments ?? []).length;
  return (
    <Panel title="Comments" subtitle={n ? <span className="num">{n} {n === 1 ? "comment" : "comments"}</span> : undefined}>
      <ul className="space-y-4 mb-4">
        {(t.comments ?? []).map((c: any) => (
          <li key={c.id} className="flex gap-3">
            <Avatar name={c.user?.name} size={28} />
            <div className="min-w-0">
              <div className="text-[13px]"><span className="font-medium">{c.user?.name}</span> <span className="text-muted text-[12.5px]">{fmtDateTime(c.created_at)}</span></div>
              <p className="text-[14px] whitespace-pre-wrap">{c.body}</p>
            </div>
          </li>
        ))}
        {!n && <li className="text-muted text-[13px]">No comments yet.</li>}
      </ul>
      <form onSubmit={(e) => { e.preventDefault(); if (body.trim()) add.mutate(undefined); }}>
        <Field label="Add a comment"><Textarea value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        <div className="flex justify-end mt-2"><Button type="submit" variant="primary" disabled={!body.trim()} loading={add.isPending}>Post comment</Button></div>
      </form>
    </Panel>
  );
}

function SubmitModal({ open, t, busy, onClose, onSubmit }: { open: boolean; t: any; busy: boolean; onClose: () => void; onSubmit: (b: any) => void }) {
  const [comments, setComments] = useState("");
  const [fileId, setFileId] = useState<string>("");
  const [picked, setPicked] = useState<FileLite[]>([]);
  useEffect(() => { if (open) { setComments(""); setFileId(""); setPicked([]); } }, [open]);
  const chosen = picked[0]?.id ?? (fileId ? Number(fileId) : null);
  const attached = (t.attachments ?? []).filter((a: any) => a.name !== "(restricted file)");
  return (
    <Modal open={open} onClose={onClose} title="Submit for review" footer={<>
      <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
      <Button variant="primary" icon={<Send size={14} />} loading={busy} onClick={() => onSubmit({ comments, ...(chosen ? { file_id: chosen } : {}) })}>Submit for review</Button>
    </>}>
      <p className="text-[13px] text-muted">The reviewer {t.reviewer?.name ? <b className="text-ink">{t.reviewer.name}</b> : "(project manager)"} will be notified. You cannot approve your own work.</p>
      <Field label="Notes for the reviewer" optional><Textarea value={comments} onChange={(e) => setComments(e.target.value)} /></Field>
      <Field label="Deliverable file" optional hint="The exact file version (checksum) is recorded with the submission; approval is blocked if it changes afterwards.">
        <Select value={fileId} onChange={(e) => { setFileId(e.target.value); setPicked([]); }} placeholder={attached.length ? "No file / choose an attached file" : "No attached files — search below"}
          options={attached.map((a: any) => ({ value: a.file_id, label: a.name }))} />
      </Field>
      {!fileId && <FilePicker value={picked} onChange={(v) => setPicked(v.slice(-1))} projectId={t.project_id} />}
    </Modal>
  );
}

function CommentModal({ open, title, label, cta, required, busy, note, onClose, onSubmit, danger }: {
  open: boolean; title: string; label: string; cta: string; required?: boolean; busy: boolean; note?: string; danger?: boolean;
  onClose: () => void; onSubmit: (c: string) => void;
}) {
  const [c, setC] = useState("");
  const [tried, setTried] = useState(false);
  useEffect(() => { if (open) { setC(""); setTried(false); } }, [open]);
  const missing = !!required && !c.trim();
  const go = () => { if (missing) { setTried(true); return; } onSubmit(c.trim()); };
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<>
      <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
      <Button variant={danger ? "danger" : "primary"} loading={busy} onClick={go}>{cta}</Button>
    </>}>
      {note && <div className="text-[13px] border border-line rounded-sm px-3 py-2 bg-surface">{note}</div>}
      <Field label={label} required={required} optional={!required} error={tried && missing ? "Describe what needs to change so the assignee can act on it." : null}>
        <Textarea value={c} onChange={(e) => setC(e.target.value)} autoFocus aria-invalid={(tried && missing) || undefined} />
      </Field>
    </Modal>
  );
}

function ReassignModal({ t, onClose }: { t: any; onClose: () => void }) {
  const [ids, setIds] = useState<number[]>((t.assignees ?? []).map((a: any) => a.id));
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const m = useAct(() => post(`/tasks/${t.id}/reassign`, { user_ids: ids, note }),
    { ok: "Task reassigned", invalidate: [["task", t.id], ["tasks"]], onDone: onClose });
  const go = () => { if (!ids.length) { setTried(true); return; } m.mutate(undefined); };
  return (
    <Modal open onClose={onClose} title="Reassign task" footer={<>
      <Button variant="ghost" onClick={onClose} disabled={m.isPending}>Cancel</Button>
      <Button variant="primary" loading={m.isPending} onClick={go}>Save assignment</Button>
    </>}>
      <Field label="Assignees" required hint="Previous assignees are kept in the assignment history." error={tried && !ids.length ? "Choose at least one person." : null}>
        <MultiUserSelect value={ids} onChange={setIds} /></Field>
      <Field label="Note" optional><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Modal>
  );
}

function EditModal({ t, onClose }: { t: any; onClose: () => void }) {
  const [f, setF] = useState({
    title: t.title ?? "", description: t.description ?? "", priority: t.priority ?? "normal", start_date: t.start_date ?? "",
    deadline: t.deadline ?? "", estimated_hours: t.estimated_hours ?? "", reviewer_id: t.reviewer_id ?? null,
    recurrence: t.recurrence ?? "", status: t.status, depends_on: (t.dependencies ?? []).map((d: any) => d.id) as number[],
  });
  const [tried, setTried] = useState(false);
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const { data: siblings = [] } = useQuery({ queryKey: ["tasks", "project-all", t.project_id], queryFn: () => get<any[]>(`/tasks?project_id=${t.project_id}`) });
  const save = useAct(() => patch(`/tasks/${t.id}`, {
    title: f.title.trim(), description: f.description, priority: f.priority, start_date: f.start_date || null, deadline: f.deadline || null,
    estimated_hours: f.estimated_hours === "" ? null : Number(f.estimated_hours), reviewer_id: f.reviewer_id,
    recurrence: f.recurrence, depends_on: f.depends_on, ...(f.status !== t.status ? { status: f.status } : {}),
  }), { ok: "Task saved", invalidate: [["task", t.id], ["tasks"]], onDone: onClose });
  const errors = {
    title: !f.title.trim() ? "Enter a task title." : null,
    deadline: f.start_date && f.deadline && f.deadline < f.start_date ? "The deadline cannot be before the start date." : null,
    estimated_hours: f.estimated_hours !== "" && (Number.isNaN(Number(f.estimated_hours)) || Number(f.estimated_hours) < 0) ? "Use 0 or a positive number of hours." : null,
  };
  const invalid = Object.values(errors).some(Boolean);
  const go = () => { if (invalid) { setTried(true); focusFirstInvalid(); return; } save.mutate(undefined); };
  const err = (k: keyof typeof errors) => (tried || k !== "title" ? errors[k] : null);
  // "approved" is only offered when it is already the current value: approval goes through the review workflow.
  const statusOpts = ["todo", "in_progress", "blocked", "submitted", "revision_required", "completed", "cancelled"].concat(f.status === "approved" ? ["approved"] : [])
    .map((v) => ({ value: v, label: TASK_STATUS_LABEL[v] ?? sentence(v) }));
  const others = siblings.filter((x) => x.id !== t.id);
  return (
    <Modal open onClose={onClose} title="Edit task" wide footer={<>
      {tried && invalid && <span role="status" className="mr-auto self-center text-[12.5px] text-danger">Check the highlighted fields.</span>}
      <Button variant="ghost" onClick={onClose} disabled={save.isPending}>Cancel</Button>
      <Button variant="primary" loading={save.isPending} onClick={go}>Save changes</Button>
    </>}>
      <Field label="Title" required error={err("title")}><Input value={f.title} onChange={(e) => set("title", e.target.value)} aria-invalid={!!err("title") || undefined} /></Field>
      <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
        <Field label="Priority"><Select value={f.priority} onChange={(e) => set("priority", e.target.value)}
          options={[{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }, { value: "urgent", label: "Urgent" }]} /></Field>
        <Field label="Status" hint="Approval uses the review workflow.">
          <Select value={f.status} onChange={(e) => set("status", e.target.value)} options={statusOpts} />
        </Field>
        <Field label="Start date" optional><Input type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} /></Field>
        <Field label="Deadline" optional error={err("deadline")}><Input type="date" value={f.deadline} onChange={(e) => set("deadline", e.target.value)} aria-invalid={!!err("deadline") || undefined} /></Field>
        <Field label="Estimated hours" optional error={err("estimated_hours")}>
          <Input type="number" min={0} step={0.5} value={f.estimated_hours} onChange={(e) => set("estimated_hours", e.target.value)} aria-invalid={!!err("estimated_hours") || undefined} /></Field>
        <Field label="Recurrence" optional><Select value={f.recurrence} onChange={(e) => set("recurrence", e.target.value)}
          options={[{ value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }]} placeholder="None" /></Field>
        <Field label="Reviewer" optional className="sm:col-span-2" hint="Leave empty to use the project manager.">
          <UserSearchSelect value={f.reviewer_id} onChange={(v) => set("reviewer_id", v)} placeholder="Project manager (default)" /></Field>
      </div>
      <Field label="Description" optional><Textarea value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
      <fieldset>
        <legend className="text-[13px] font-medium mb-1">Depends on <span className="text-muted font-normal text-[12px]">(optional)</span></legend>
        <div className="max-h-44 overflow-y-auto border border-line rounded-sm p-2 space-y-0.5">
          {others.map((x) => (
            <div key={x.id}><Checkbox label={<span className="text-[13.5px]">{x.title} <span className="text-muted">({TASK_STATUS_LABEL[x.status] ?? sentence(x.status)})</span></span>}
              checked={f.depends_on.includes(x.id)}
              onChange={(v) => set("depends_on", v ? [...f.depends_on, x.id] : f.depends_on.filter((d) => d !== x.id))} /></div>
          ))}
          {others.length === 0 && <div className="text-muted text-[13px]">No other tasks in this project.</div>}
        </div>
        <p className="text-[12.5px] text-muted mt-1">Work cannot start until these tasks are completed or approved.</p>
      </fieldset>
    </Modal>
  );
}

function AttachModal({ t, onClose }: { t: any; onClose: () => void }) {
  const [files, setFiles] = useState<FileLite[]>([]);
  const m = useAct(() => post(`/tasks/${t.id}/attachments`, { file_ids: files.map((f) => f.id) }),
    { ok: "Files attached", invalidate: [["task", t.id]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Attach files" footer={<>
      <Button variant="ghost" onClick={onClose} disabled={m.isPending}>Cancel</Button>
      <Button variant="primary" icon={<Paperclip size={14} />} disabled={!files.length} loading={m.isPending} onClick={() => m.mutate(undefined)}>
        Attach{files.length ? ` ${files.length} ${files.length === 1 ? "file" : "files"}` : ""}</Button>
    </>}>
      <p className="text-[13px] text-muted">Attaching a file grants the task assignees access to it. You need share rights on the file.</p>
      <FilePicker value={files} onChange={setFiles} projectId={t.project_id} requireAction="share" />
    </Modal>
  );
}
