import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Hash, Megaphone, MessageSquarePlus, Paperclip, Pin, Reply, Search, Trash2, Users, X, Download, FolderKanban, ClipboardList, Building2 } from "lucide-react";
import { del, download, errMsg, get, post, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useLive, useLiveEvent } from "../hooks/useLive";
import { FilePicker, MultiUserSelect, UserSelect, type FileLite } from "../components/pickers";
import { Avatar, Badge, Button, Empty, ErrorBox, Field, Input, Modal, Select, Spinner, cx, fmtDate, fmtDateTime,
  fmtTime, toast } from "../components/ui";
import { useDepartments } from "./files/common";

const GROUPS: { kind: string; label: string; icon: ReactNode }[] = [
  { kind: "announcement", label: "Announcements", icon: <Megaphone size={13} /> },
  { kind: "project", label: "Projects", icon: <FolderKanban size={13} /> },
  { kind: "task", label: "Tasks", icon: <ClipboardList size={13} /> },
  { kind: "department", label: "Departments", icon: <Building2 size={13} /> },
  { kind: "group", label: "Groups", icon: <Hash size={13} /> },
  { kind: "direct", label: "Direct messages", icon: <Users size={13} /> },
];

export default function Messenger() {
  const [sp, setSp] = useSearchParams();
  const qc = useQueryClient();
  const { connected } = useLive();
  const channelId = sp.get("channel") ? Number(sp.get("channel")) : null;
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [dmOpen, setDmOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const channels = useQuery({ queryKey: ["chat-channels"], queryFn: () => get<any[]>("/chat/channels") });
  const results = useQuery({ queryKey: ["chat-search", searchQ], queryFn: () => get<any[]>(`/chat/search${qs({ q: searchQ })}`), enabled: searchQ.length >= 2 });
  useLiveEvent("message", () => qc.invalidateQueries({ queryKey: ["chat-channels"] }));
  const select = (id: number) => { const n = new URLSearchParams(sp); n.set("channel", String(id)); setSp(n); };
  useEffect(() => {
    if (!channelId && channels.data?.length) select(channels.data[0].id);
  }, [channelId, channels.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = channels.data?.find((c) => c.id === channelId);
  const shown = (channels.data ?? []).filter((c) => !filter || c.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="flex h-full min-h-[520px]">
      {/* channel list */}
      <aside className="w-64 shrink-0 border-r border-line flex flex-col min-h-0">
        <div className="p-2 border-b border-line space-y-1.5">
          <div className="flex items-center justify-between">
            <h1 className="font-semibold text-[15px]">Messenger</h1>
            <span className={cx("text-[10.5px]", connected ? "text-ok" : "text-warn")} title={connected ? "Live updates connected" : "Reconnecting…"}>
              {connected ? "● Live" : "○ Offline"}
            </span>
          </div>
          <div className="flex gap-1">
            <Button size="sm" icon={<MessageSquarePlus size={12} />} onClick={() => setDmOpen(true)}>Direct</Button>
            <Button size="sm" icon={<Users size={12} />} onClick={() => setGroupOpen(true)}>Group</Button>
          </div>
          <Input aria-label="Filter conversations" placeholder="Filter conversations…" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-7" />
          <form onSubmit={(e) => { e.preventDefault(); setSearchQ(search.trim()); }} className="flex gap-1">
            <Input aria-label="Search messages" placeholder="Search messages…" value={search} onChange={(e) => { setSearch(e.target.value); if (!e.target.value) setSearchQ(""); }} className="h-7" />
            <Button size="sm" type="submit" aria-label="Search messages"><Search size={12} /></Button>
          </form>
        </div>
        <div className="flex-1 overflow-y-auto py-1">
          {searchQ.length >= 2 ? (
            <div>
              <div className="px-3 py-1 flex items-center justify-between label-caps">Results <button onClick={() => { setSearch(""); setSearchQ(""); }} aria-label="Clear search"><X size={12} /></button></div>
              {results.isLoading && <div className="px-3"><Spinner /></div>}
              {results.data?.length === 0 && <div className="px-3 text-muted text-[12px]">No messages found.</div>}
              {results.data?.map((m) => (
                <button key={m.id} onClick={() => select(m.channel_id)} className="w-full text-left px-3 py-1.5 hover:bg-surface border-b border-line">
                  <div className="text-[11px] text-muted">{channels.data?.find((c) => c.id === m.channel_id)?.name ?? "Conversation"} · {fmtDateTime(m.created_at)}</div>
                  <div className="text-[12px]"><span className="font-semibold">{m.user?.name}: </span>{m.body}</div>
                </button>
              ))}
            </div>
          ) : (
            <>
              {channels.isLoading && <div className="px-3"><Spinner /></div>}
              {channels.error && <div className="px-2"><ErrorBox error={channels.error} /></div>}
              {GROUPS.map((g) => {
                const list = shown.filter((c) => c.kind === g.kind);
                if (!list.length) return null;
                return (
                  <div key={g.kind} className="mb-2">
                    <div className="px-3 py-1 label-caps">{g.label}</div>
                    {list.map((c) => (
                      <button key={c.id} onClick={() => select(c.id)}
                        className={cx("w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-surface", c.id === channelId && "bg-surface-2")}>
                        <span className="text-muted">{c.kind === "direct" ? <Avatar name={c.name} size={18} /> : g.icon}</span>
                        <span className="flex-1 min-w-0">
                          <span className={cx("block truncate text-[12.5px]", c.unread > 0 && "font-semibold")}>{c.name}</span>
                          {c.last_message && <span className="block truncate text-[11px] text-muted">{c.last_message.body}</span>}
                        </span>
                        {c.unread > 0 && <span className="bg-primary text-on-primary text-[10px] font-semibold px-1.5 min-w-[18px] text-center num" aria-label={`${c.unread} unread`}>{c.unread}</span>}
                      </button>
                    ))}
                  </div>
                );
              })}
              {channels.data?.length === 0 && <div className="px-3 text-muted text-[12px]">No conversations yet.</div>}
            </>
          )}
        </div>
      </aside>

      {/* thread */}
      <section className="flex-1 min-w-0 flex">
        {current ? <Thread key={current.id} channel={current} /> : (
          <div className="flex-1 flex items-center justify-center text-muted text-[12px]">{channels.isLoading ? "Loading…" : "Select a conversation."}</div>
        )}
      </section>

      <NewDirect open={dmOpen} onClose={() => setDmOpen(false)} onOpened={(id) => { setDmOpen(false); select(id); }} />
      <NewGroup open={groupOpen} onClose={() => setGroupOpen(false)} onCreated={(id) => { setGroupOpen(false); select(id); }} />
    </div>
  );
}

// ------------------------------------------------------------------ thread
const PAGE = 50;

function Thread({ channel }: { channel: any }) {
  const cid = channel.id as number;
  const qc = useQueryClient();
  const { me, has } = useAuth();
  const { send: wsSend, connected, reconnects } = useLive();
  const myId = me?.user.id;
  const [msgs, setMsgs] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [side, setSide] = useState<"none" | "members" | "pinned">("none");
  const [typing, setTyping] = useState<Record<number, number>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const preserve = useRef<number | null>(null);
  const stick = useRef(true);
  const lastId = msgs.length ? msgs[msgs.length - 1].id : 0;
  const lastIdRef = useRef(0);
  lastIdRef.current = lastId;

  const members = useQuery({ queryKey: ["chat-members", cid], queryFn: () => get<any[]>(`/chat/channels/${cid}/members`) });
  const pinned = useQuery({ queryKey: ["chat-pinned", cid], queryFn: () => get<any[]>(`/chat/channels/${cid}/pinned`) });
  const pinnedIds = useMemo(() => new Set((pinned.data ?? []).map((m) => m.id)), [pinned.data]);
  const memberById = useMemo(() => new Map((members.data ?? []).map((m) => [m.id, m])), [members.data]);

  // initial load
  useEffect(() => {
    let off = false;
    setLoading(true);
    get<any>(`/chat/channels/${cid}/messages${qs({ limit: PAGE })}`).then((d) => {
      if (off) return;
      setMsgs(d.messages); setReceipts(d.read_receipts); setHasMore(d.messages.length >= PAGE); stick.current = true;
    }).catch((e) => !off && setError(e)).finally(() => !off && setLoading(false));
    return () => { off = true; };
  }, [cid]);

  // subscribe for typing events (re-done after reconnect)
  useEffect(() => { if (connected) wsSend({ type: "subscribe", channel_id: cid }); }, [cid, connected, reconnects]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchNew = useCallback(async () => {
    const after = lastIdRef.current;
    if (!after) {
      const d = await get<any>(`/chat/channels/${cid}/messages${qs({ limit: PAGE })}`);
      setMsgs(d.messages);
      return;
    }
    const d = await get<any>(`/chat/channels/${cid}/messages${qs({ after_id: after })}`);
    if (d.messages.length) setMsgs((cur) => {
      const seen = new Set(cur.map((m) => m.id));
      return [...cur, ...d.messages.filter((m: any) => !seen.has(m.id))];
    });
    setReceipts(d.read_receipts);
  }, [cid]);

  // missed messages after a reconnect
  useEffect(() => { if (reconnects > 0) fetchNew().catch(() => {}); }, [reconnects, fetchNew]);

  useLiveEvent("message", (ev) => { if (ev.channel_id === cid) { setTyping((t) => { const n = { ...t }; delete n[ev.from_id]; return n; }); fetchNew().catch(() => {}); } });
  useLiveEvent("message_deleted", (ev) => {
    if (ev.channel_id === cid) setMsgs((m) => m.map((x) => (x.id === ev.message_id ? { ...x, deleted: true, body: "" } : x)));
  });
  useLiveEvent("pin", (ev) => { if (ev.channel_id === cid) qc.invalidateQueries({ queryKey: ["chat-pinned", cid] }); });
  useLiveEvent("read", (ev) => {
    if (ev.channel_id !== cid || ev.user_id === myId) return;
    setReceipts((rs) => rs.map((r) => r.user?.id === ev.user_id ? { ...r, last_read_message_id: ev.last_read_message_id } : r));
  });
  useLiveEvent("typing", (ev) => { if (ev.channel_id === cid) setTyping((t) => ({ ...t, [ev.user_id]: Date.now() })); });
  useEffect(() => {
    const i = setInterval(() => setTyping((t) => {
      const now = Date.now();
      const n = Object.fromEntries(Object.entries(t).filter(([, at]) => now - at < 4000));
      return Object.keys(n).length === Object.keys(t).length ? t : n;
    }), 1500);
    return () => clearInterval(i);
  }, []);

  // mark read when newest message changes
  useEffect(() => {
    if (!lastId) return;
    post(`/chat/channels/${cid}/read${qs({ message_id: lastId })}`).then(() => {
      qc.invalidateQueries({ queryKey: ["chat-channels"] });
      qc.invalidateQueries({ queryKey: ["chat-unread"] });
    }).catch(() => {});
  }, [cid, lastId, qc]);

  // scrolling: stick to bottom for new messages; keep position when loading older ones
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (preserve.current !== null) { el.scrollTop = el.scrollHeight - preserve.current; preserve.current = null; }
    else if (stick.current) el.scrollTop = el.scrollHeight;
  }, [msgs]);

  const loadOlder = async () => {
    if (!hasMore || loadingOlder || !msgs.length) return;
    setLoadingOlder(true);
    try {
      const d = await get<any>(`/chat/channels/${cid}/messages${qs({ before_id: msgs[0].id, limit: PAGE })}`);
      preserve.current = (scroller.current?.scrollHeight ?? 0) - (scroller.current?.scrollTop ?? 0);
      setMsgs((cur) => [...d.messages, ...cur]);
      setHasMore(d.messages.length >= PAGE);
    } catch (e) { toast.error(errMsg(e)); } finally { setLoadingOlder(false); }
  };
  const onScroll = () => {
    const el = scroller.current!;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (el.scrollTop < 40) loadOlder();
  };

  const pin = useMutation({
    mutationFn: (id: number) => post<any>(`/chat/messages/${id}/pin`),
    onSuccess: (d, id) => { setMsgs((cur) => cur.map((m) => m.id === id ? { ...m, pinned: d.pinned } : m)); qc.invalidateQueries({ queryKey: ["chat-pinned", cid] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const remove = useMutation({
    mutationFn: (id: number) => del(`/chat/messages/${id}`),
    onSuccess: (_d, id) => { setMsgs((cur) => cur.map((m) => m.id === id ? { ...m, deleted: true, body: "", attachments: [] } : m)); qc.invalidateQueries({ queryKey: ["chat-pinned", cid] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const [replyTo, setReplyTo] = useState<any>(null);
  const readOnly = channel.kind === "announcement" && !has("announcements.post");
  const typingNames = Object.keys(typing).map((u) => memberById.get(Number(u))?.name).filter(Boolean);
  const isPinned = (m: any) => (pinned.data ? pinnedIds.has(m.id) : m.pinned);
  // "seen by" for my latest message
  const myLast = [...msgs].reverse().find((m) => m.user?.id === myId && !m.deleted);
  const seenBy = myLast ? receipts.filter((r) => r.last_read_message_id >= myLast.id).map((r) => r.user?.name) : [];

  return (
    <div className="flex-1 flex min-w-0">
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-11 border-b border-line px-4 flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate">{channel.name}</div>
            <div className="text-[11px] text-muted">
              {channel.kind === "direct" ? channel.other_user?.designation || "Direct message" : `${channel.member_count} members`}
              {channel.project_id && <> · <Link className="hover:underline" to={`/projects/${channel.project_id}`}>Open project</Link></>}
              {channel.task_id && <> · <Link className="hover:underline" to={`/tasks/${channel.task_id}`}>Open task</Link></>}
            </div>
          </div>
          <Button size="sm" variant={side === "pinned" ? "default" : "ghost"} icon={<Pin size={12} />} onClick={() => setSide(side === "pinned" ? "none" : "pinned")}>
            Pinned{pinned.data?.length ? ` ${pinned.data.length}` : ""}
          </Button>
          <Button size="sm" variant={side === "members" ? "default" : "ghost"} icon={<Users size={12} />} onClick={() => setSide(side === "members" ? "none" : "members")}>Members</Button>
        </header>
        <div ref={scroller} onScroll={onScroll} className="flex-1 overflow-y-auto px-4 py-3" role="log" aria-live="polite" aria-label="Messages">
          {loading ? <Spinner /> : error ? <ErrorBox error={error} /> : (
            <>
              {hasMore ? (
                <div className="text-center mb-2"><Button size="sm" variant="ghost" disabled={loadingOlder} onClick={loadOlder}>{loadingOlder ? "Loading…" : "Load earlier messages"}</Button></div>
              ) : msgs.length > 0 && <div className="text-center text-[11px] text-muted mb-3">Beginning of conversation</div>}
              {msgs.length === 0 && <Empty>No messages yet. Say hello.</Empty>}
              {msgs.map((m, i) => {
                const prev = msgs[i - 1];
                const newDay = !prev || fmtDate(prev.created_at) !== fmtDate(m.created_at);
                const grouped = !newDay && prev && prev.user?.id === m.user?.id && !m.reply_to && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60_000;
                return (
                  <Fragment key={m.id}>
                    {newDay && <div className="text-center text-[11px] text-muted my-2 label-caps">{fmtDate(m.created_at)}</div>}
                    <MessageRow m={m} grouped={!!grouped} mine={m.user?.id === myId} pinned={isPinned(m)} myUsername={me?.user.username}
                      onPin={() => pin.mutate(m.id)} onDelete={() => { if (confirm("Delete this message?")) remove.mutate(m.id); }}
                      onReply={readOnly ? undefined : () => setReplyTo(m)} />
                  </Fragment>
                );
              })}
              {seenBy.length > 0 && <div className="text-right text-[10.5px] text-muted mt-1">Seen by {seenBy.join(", ")}</div>}
            </>
          )}
        </div>
        <div className="h-5 px-4 text-[11px] text-muted">{typingNames.length > 0 && `${typingNames.join(", ")} ${typingNames.length > 1 ? "are" : "is"} typing…`}</div>
        {readOnly ? (
          <div className="border-t border-line px-4 py-3 text-[12px] text-muted">Only authorized staff can post announcements.</div>
        ) : (
          <Composer cid={cid} members={members.data ?? []} replyTo={replyTo} clearReply={() => setReplyTo(null)}
            onSent={(m) => { stick.current = true; setMsgs((cur) => cur.some((x) => x.id === m.id) ? cur : [...cur, m]); }}
            onTyping={() => wsSend({ type: "typing", channel_id: cid })} />
        )}
      </div>
      {side !== "none" && (
        <aside className="w-64 shrink-0 border-l border-line flex flex-col min-h-0">
          <div className="h-11 px-3 border-b border-line flex items-center justify-between">
            <span className="label-caps !text-ink">{side === "pinned" ? "Pinned messages" : "Members"}</span>
            <button aria-label="Close panel" onClick={() => setSide("none")} className="p-1 hover:bg-surface"><X size={13} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-2">
            {side === "members" && (members.isLoading ? <Spinner /> : (members.data ?? []).map((u) => (
              <div key={u.id} className="flex items-center gap-2">
                <Avatar name={u.name} />
                <div className="flex-1 min-w-0">
                  <div className="truncate text-[12.5px]">{u.name}{u.id === myId && <span className="text-muted"> (you)</span>}</div>
                  <div className="truncate text-[11px] text-muted">@{u.username}{u.designation ? ` · ${u.designation}` : ""}</div>
                </div>
                <span className={cx("w-2 h-2 rounded-full", u.online ? "bg-ok" : "bg-line-strong")} title={u.online ? "Online" : "Offline"} />
              </div>
            )))}
            {side === "pinned" && (pinned.isLoading ? <Spinner /> : (pinned.data ?? []).length === 0 ? <Empty>No pinned messages.</Empty> : pinned.data!.map((m) => (
              <div key={m.id} className="border border-line p-2 text-[12px]">
                <div className="text-[11px] text-muted mb-0.5">{m.user?.name} · {fmtDateTime(m.created_at)}</div>
                <div className="whitespace-pre-wrap break-words">{m.body}</div>
                <button className="text-[11px] text-muted hover:underline mt-1" onClick={() => pin.mutate(m.id)}>Unpin</button>
              </div>
            )))}
          </div>
        </aside>
      )}
    </div>
  );
}

function renderBody(body: string, myUsername?: string) {
  const parts = body.split(/(@[\w.\-]+)/g);
  return parts.map((p, i) => p.startsWith("@")
    ? <span key={i} className={cx("font-semibold", p.slice(1).toLowerCase() === myUsername?.toLowerCase() && "bg-surface-2 px-0.5")}>{p}</span>
    : <Fragment key={i}>{p}</Fragment>);
}

function MessageRow({ m, grouped, mine, pinned, myUsername, onPin, onDelete, onReply }: {
  m: any; grouped: boolean; mine: boolean; pinned: boolean; myUsername?: string; onPin: () => void; onDelete: () => void; onReply?: () => void;
}) {
  return (
    <div className={cx("group flex gap-2 px-1 -mx-1 hover:bg-surface", grouped ? "py-0.5" : "pt-2 pb-0.5")}>
      <div className="w-[26px] shrink-0">{!grouped && <Avatar name={m.user?.name} size={26} />}</div>
      <div className="flex-1 min-w-0">
        {!grouped && (
          <div className="text-[12px]"><span className="font-semibold">{m.user?.name ?? "—"}</span> <span className="text-muted num">{fmtTime(m.created_at)}</span>
            {m.edited_at && <span className="text-muted"> (edited)</span>}</div>
        )}
        {m.reply_to && (
          <div className="border-l-2 border-line-strong pl-2 text-[11.5px] text-muted my-0.5 truncate">↪ {m.reply_to.user}: {m.reply_to.body}</div>
        )}
        {m.deleted ? <div className="text-muted italic text-[12px]">Message deleted</div> : (
          <div className="whitespace-pre-wrap break-words">{renderBody(m.body, myUsername)}</div>
        )}
        {!m.deleted && (m.attachments ?? []).length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-1">
            {m.attachments.map((a: any) => (
              <span key={a.file_id} className="inline-flex items-center gap-1 border border-line px-1.5 h-6 text-[11.5px] bg-bg">
                <Paperclip size={11} className="text-muted" />
                {a.has_access ? <Link to={`/files?file=${a.file_id}`} className="hover:underline">{a.name}</Link> : <span className="text-muted">{a.name}</span>}
                {a.can_download && <button aria-label={`Download ${a.name}`} onClick={() => download(`/files/${a.file_id}/download`)}><Download size={11} /></button>}
              </span>
            ))}
          </div>
        )}
        {pinned && !m.deleted && <Badge>Pinned</Badge>}
      </div>
      {!m.deleted && (
        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex items-start gap-0.5 shrink-0">
          {onReply && <button aria-label="Reply" title="Reply" className="p-1 hover:bg-surface-2" onClick={onReply}><Reply size={12} /></button>}
          <button aria-label={pinned ? "Unpin" : "Pin"} title={pinned ? "Unpin" : "Pin"} className="p-1 hover:bg-surface-2" onClick={onPin}><Pin size={12} /></button>
          {mine && <button aria-label="Delete message" title="Delete" className="p-1 hover:bg-surface-2 text-danger" onClick={onDelete}><Trash2 size={12} /></button>}
        </div>
      )}
    </div>
  );
}

function Composer({ cid, members, replyTo, clearReply, onSent, onTyping }: {
  cid: number; members: any[]; replyTo: any; clearReply: () => void; onSent: (m: any) => void; onTyping: () => void;
}) {
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<FileLite[]>([]);
  const [attach, setAttach] = useState(false);
  const [mention, setMention] = useState<{ q: string; start: number } | null>(null);
  const [hi, setHi] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const lastTyping = useRef(0);
  const sendM = useMutation({
    mutationFn: () => post<any>(`/chat/channels/${cid}/messages`, { body, reply_to_id: replyTo?.id ?? null, file_ids: files.map((f) => f.id) }),
    onSuccess: (m) => { setBody(""); setFiles([]); setAttach(false); clearReply(); onSent(m); ta.current?.focus(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const candidates = mention
    ? members.filter((u) => u.username?.toLowerCase().includes(mention.q.toLowerCase()) || u.name?.toLowerCase().includes(mention.q.toLowerCase())).slice(0, 6)
    : [];
  const update = (v: string, caret: number) => {
    setBody(v);
    const before = v.slice(0, caret);
    const mm = before.match(/(^|\s)@([\w.\-]*)$/);
    setMention(mm ? { q: mm[2], start: caret - mm[2].length - 1 } : null);
    setHi(0);
    if (Date.now() - lastTyping.current > 3000) { lastTyping.current = Date.now(); onTyping(); }
  };
  const pick = (u: any) => {
    if (!mention) return;
    const caret = ta.current?.selectionStart ?? body.length;
    const v = body.slice(0, mention.start) + "@" + u.username + " " + body.slice(caret);
    setBody(v); setMention(null);
    requestAnimationFrame(() => ta.current?.focus());
  };
  const canSend = (body.trim() || files.length) && !sendM.isPending;
  return (
    <div className="border-t border-line p-3 space-y-2 relative">
      {replyTo && (
        <div className="flex items-center gap-2 text-[11.5px] text-muted border-l-2 border-line-strong pl-2">
          <span className="flex-1 truncate">Replying to {replyTo.user?.name}: {replyTo.body}</span>
          <button aria-label="Cancel reply" onClick={clearReply}><X size={12} /></button>
        </div>
      )}
      {attach && (
        <div className="border border-line p-2">
          <div className="label-caps mb-1">Link files you can access</div>
          <FilePicker value={files} onChange={setFiles} />
          <div className="text-[11px] text-muted mt-1">Members without access to a file will see it as restricted.</div>
        </div>
      )}
      {!attach && files.length > 0 && <div className="text-[11.5px] text-muted">{files.length} file(s) attached</div>}
      {candidates.length > 0 && (
        <ul className="absolute bottom-full left-3 mb-1 w-64 bg-bg border border-line-strong shadow-sm z-10" role="listbox" aria-label="Mention suggestions">
          {candidates.map((u, i) => (
            <li key={u.id} role="option" aria-selected={i === hi}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(u); }}
                className={cx("w-full text-left px-2 py-1 text-[12px] flex gap-2", i === hi ? "bg-surface-2" : "hover:bg-surface")}>
                <span className="font-semibold">@{u.username}</span><span className="text-muted truncate">{u.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2 items-end">
        <Button size="sm" variant={attach ? "default" : "ghost"} aria-label="Attach files" title="Attach files" onClick={() => setAttach(!attach)}><Paperclip size={13} /></Button>
        <textarea ref={ta} aria-label="Message" placeholder="Write a message… (Enter to send, Shift+Enter for a new line, @ to mention)"
          className="w-full px-2 py-1.5 border border-line-strong rounded-sm bg-bg text-[13px] min-h-[38px] max-h-40 flex-1" rows={1} value={body}
          onChange={(e) => update(e.target.value, e.target.selectionStart)}
          onKeyDown={(e) => {
            if (candidates.length) {
              if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => (h + 1) % candidates.length); return; }
              if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => (h - 1 + candidates.length) % candidates.length); return; }
              if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(candidates[hi]); return; }
              if (e.key === "Escape") { setMention(null); return; }
            }
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (canSend) sendM.mutate(); }
          }} />
        <Button variant="primary" disabled={!canSend} onClick={() => sendM.mutate()}>Send</Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ new conversations
function NewDirect({ open, onClose, onOpened }: { open: boolean; onClose: () => void; onOpened: (id: number) => void }) {
  const qc = useQueryClient();
  const { me } = useAuth();
  const [uid, setUid] = useState<number | null>(null);
  const m = useMutation({
    mutationFn: () => post<any>("/chat/direct", { user_id: uid }),
    onSuccess: (c) => { qc.invalidateQueries({ queryKey: ["chat-channels"] }); setUid(null); onOpened(c.id); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open={open} onClose={onClose} title="New direct message" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!uid || m.isPending} onClick={() => m.mutate()}>Open conversation</Button></>}>
      <Field label="Colleague"><UserSelect value={uid} onChange={setUid} exclude={me ? [me.user.id] : []} /></Field>
    </Modal>
  );
}

function NewGroup({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: number) => void }) {
  const qc = useQueryClient();
  const { has, me } = useAuth();
  const deps = useDepartments();
  const [name, setName] = useState("");
  const [kind, setKind] = useState("group");
  const [dep, setDep] = useState<number | null>(null);
  const [users, setUsers] = useState<number[]>([]);
  const m = useMutation({
    mutationFn: () => post<any>("/chat/groups", { name, user_ids: users, kind, department_id: kind === "department" ? dep : null, task_id: null }),
    onSuccess: (c) => { qc.invalidateQueries({ queryKey: ["chat-channels"] }); setName(""); setUsers([]); setDep(null); setKind("group"); onCreated(c.id); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const ready = name.trim() && (kind !== "department" || dep);
  return (
    <Modal open={open} onClose={onClose} title="New group conversation" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!ready || m.isPending} onClick={() => m.mutate()}>Create</Button></>}>
      <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={160} /></Field>
      {has("employees.manage") && (
        <Field label="Type"><Select value={kind} onChange={(e) => setKind(e.target.value)} options={[{ value: "group", label: "Group" }, { value: "department", label: "Department channel" }]} /></Field>
      )}
      {kind === "department" && (
        <Field label="Department" hint="Everyone in the department is added automatically.">
          <Select value={dep ?? ""} onChange={(e) => setDep(e.target.value ? Number(e.target.value) : null)} options={(deps.data ?? []).map((d) => ({ value: d.id, label: d.name }))} placeholder="Select department…" />
        </Field>
      )}
      <Field label={kind === "department" ? "Additional members" : "Members"}>
        <MultiUserSelect value={users} onChange={setUsers} filter={(u) => u.id !== me?.user.id} />
      </Field>
      <div className="text-[11px] text-muted">Task conversations are started from the task page.</div>
    </Modal>
  );
}
