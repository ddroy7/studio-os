import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Hash, Megaphone, MessageSquarePlus, Paperclip, Pin, PinOff, Reply, Search, Send, Trash2, Users, X, Download, FolderKanban,
  ClipboardList, Building2, WifiOff } from "lucide-react";
import { del, download, errMsg, get, post, qs } from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useLive, useLiveEvent } from "../hooks/useLive";
import { FilePicker, MultiUserSelect, UserSelect, type FileLite } from "../components/pickers";
import { Avatar, Badge, Button, Empty, ErrorBox, Field, IconButton, Input, Modal, Select, Spinner, cx, fmtDateTime,
  fmtTime, toast } from "../components/ui";
import { Resizer, useDepartments, useStoredWidth } from "./files/common";

const GROUPS: { kind: string; label: string; icon: ReactNode }[] = [
  { kind: "announcement", label: "Announcements", icon: <Megaphone size={15} /> },
  { kind: "project", label: "Projects", icon: <FolderKanban size={15} /> },
  { kind: "task", label: "Tasks", icon: <ClipboardList size={15} /> },
  { kind: "department", label: "Departments", icon: <Building2 size={15} /> },
  { kind: "group", label: "Groups", icon: <Hash size={15} /> },
  { kind: "direct", label: "Direct messages", icon: <Users size={15} /> },
];
const groupIcon = (kind: string) => GROUPS.find((g) => g.kind === kind)?.icon ?? <Hash size={15} />;

// Dates are shown in office time (Asia/Dhaka), like the rest of the app.
const TZ = "Asia/Dhaka";
const dayKey = (v: string) => new Date(v).toLocaleDateString("en-CA", { timeZone: TZ });
function dayLabel(v: string) {
  const k = dayKey(v);
  const now = new Date();
  if (k === dayKey(now.toISOString())) return "Today";
  if (k === dayKey(new Date(now.getTime() - 86_400_000).toISOString())) return "Yesterday";
  return new Date(v).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ });
}
/** Conversation-list timestamp: time for today, otherwise a short date. */
function shortWhen(v?: string) {
  if (!v) return "";
  if (dayKey(v) === dayKey(new Date().toISOString())) return fmtTime(v);
  return new Date(v).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: TZ });
}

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
  const [sideW, setSideW, sideLim] = useStoredWidth("studioos.messenger.sidebarWidth", 300, 240, 460);
  const channels = useQuery({ queryKey: ["chat-channels"], queryFn: () => get<any[]>("/chat/channels") });
  const results = useQuery({ queryKey: ["chat-search", searchQ], queryFn: () => get<any[]>(`/chat/search${qs({ q: searchQ })}`), enabled: searchQ.length >= 2 });
  useLiveEvent("message", () => qc.invalidateQueries({ queryKey: ["chat-channels"] }));
  const select = (id: number) => { const n = new URLSearchParams(sp); n.set("channel", String(id)); setSp(n); };
  useEffect(() => {
    if (!channelId && channels.data?.length) select(channels.data[0].id);
  }, [channelId, channels.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = channels.data?.find((c) => c.id === channelId);
  const shown = (channels.data ?? []).filter((c) => !filter || c.name.toLowerCase().includes(filter.toLowerCase()));
  const totalUnread = (channels.data ?? []).reduce((a, c) => a + (c.unread ?? 0), 0);

  return (
    <div className="flex h-full min-h-[520px]">
      {/* conversation list */}
      <aside className="shrink-0 flex flex-col min-h-0 bg-bg" style={{ width: sideW }} aria-label="Conversations">
        <div className="px-4 pt-4 pb-3 border-b border-line space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="t-page">Messenger</h1>
            {!connected && <span className="inline-flex items-center gap-1 text-[12.5px] text-warn" title="Live updates disconnected — reconnecting"><WifiOff size={14} aria-hidden />Reconnecting…</span>}
          </div>
          {totalUnread > 0 && <div className="text-[12.5px] text-muted num -mt-2">{totalUnread} unread {totalUnread === 1 ? "message" : "messages"}</div>}
          <div className="flex gap-2">
            <Button className="flex-1" icon={<MessageSquarePlus size={15} />} onClick={() => setDmOpen(true)}>New direct</Button>
            <Button className="flex-1" icon={<Users size={15} />} onClick={() => setGroupOpen(true)}>New group</Button>
          </div>
          <Input aria-label="Filter conversations" placeholder="Filter conversations…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <form role="search" onSubmit={(e) => { e.preventDefault(); setSearchQ(search.trim()); }} className="flex gap-2">
            <Input aria-label="Search messages" placeholder="Search messages…" value={search} onChange={(e) => { setSearch(e.target.value); if (!e.target.value) setSearchQ(""); }} />
            <IconButton type="submit" label="Search messages" tipPos="left" className="border border-line-strong shrink-0"><Search size={16} /></IconButton>
          </form>
        </div>
        <div className="flex-1 overflow-y-auto py-2">
          {searchQ.length >= 2 ? (
            <div>
              <div className="pl-4 pr-2 pb-1 flex items-center justify-between">
                <h2 className="text-[13.5px] font-semibold">Search results{results.data ? <span className="text-muted font-normal num"> ({results.data.length})</span> : null}</h2>
                <IconButton label="Clear search" tipPos="left" className="h-8 w-8" onClick={() => { setSearch(""); setSearchQ(""); }}><X size={15} /></IconButton>
              </div>
              {results.isLoading && <div className="px-4"><Spinner /></div>}
              {results.error && <div className="px-4"><ErrorBox error={results.error} /></div>}
              {results.data?.length === 0 && <div className="px-4 text-muted text-[13px]">No messages found.</div>}
              {results.data?.map((m) => (
                <button key={m.id} onClick={() => select(m.channel_id)} className="w-full text-left px-4 py-2 hover:bg-surface border-b border-line">
                  <div className="text-[12.5px] text-muted truncate">{channels.data?.find((c) => c.id === m.channel_id)?.name ?? "Conversation"} · <span className="num">{fmtDateTime(m.created_at)}</span></div>
                  <div className="text-[13.5px] line-clamp-2"><span className="font-semibold">{m.user?.name}: </span>{m.body}</div>
                </button>
              ))}
            </div>
          ) : (
            <>
              {channels.isLoading && <div className="px-4"><Spinner /></div>}
              {channels.error && <div className="px-3"><ErrorBox error={channels.error} /></div>}
              {GROUPS.map((g) => {
                const list = shown.filter((c) => c.kind === g.kind);
                if (!list.length) return null;
                return (
                  <div key={g.kind} className="mb-3">
                    <h2 className="px-4 h-7 flex items-center label-caps">{g.label}</h2>
                    <ul>
                      {list.map((c) => (
                        <li key={c.id}>
                          <ConversationItem c={c} active={c.id === channelId} onSelect={() => select(c.id)} />
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
              {channels.data && shown.length === 0 && (
                <div className="px-4 text-muted text-[13px]">{channels.data.length === 0 ? "No conversations yet." : `No conversations match “${filter}”.`}</div>
              )}
            </>
          )}
        </div>
      </aside>
      <div className="border-l border-line flex"><Resizer width={sideW} onChange={setSideW} min={sideLim.min} max={sideLim.max} label="Resize conversation list" /></div>

      {/* thread */}
      <section className="flex-1 min-w-0 flex" aria-label="Conversation">
        {current ? <Thread key={current.id} channel={current} /> : (
          <div className="flex-1 flex items-center justify-center text-muted text-[13.5px]">{channels.isLoading ? "Loading…" : "Select a conversation."}</div>
        )}
      </section>

      <NewDirect open={dmOpen} onClose={() => setDmOpen(false)} onOpened={(id) => { setDmOpen(false); select(id); }} />
      <NewGroup open={groupOpen} onClose={() => setGroupOpen(false)} onCreated={(id) => { setGroupOpen(false); select(id); }} />
    </div>
  );
}

function ConversationItem({ c, active, onSelect }: { c: any; active: boolean; onSelect: () => void }) {
  const unread = c.unread > 0;
  const lm = c.last_message;
  return (
    <button type="button" onClick={onSelect} aria-current={active ? "true" : undefined}
      className={cx("w-full text-left pl-4 pr-3 py-2 flex items-center gap-3 hover:bg-surface", active && "bg-surface-2 hover:bg-surface-2")}>
      {c.kind === "direct" ? <Avatar name={c.name} size={32} /> : (
        <span className="h-8 w-8 rounded-full bg-surface-2 border border-line inline-flex items-center justify-center text-muted shrink-0" aria-hidden>{groupIcon(c.kind)}</span>
      )}
      <span className="flex-1 min-w-0">
        <span className="flex items-baseline gap-2">
          <span className={cx("flex-1 truncate text-[14px]", unread ? "font-semibold text-ink" : "font-medium")}>{c.name}</span>
          {lm && <span className={cx("text-[12px] num shrink-0", unread ? "text-ink font-medium" : "text-muted")}>{shortWhen(lm.at)}</span>}
        </span>
        <span className="flex items-center gap-2">
          <span className={cx("flex-1 truncate text-[12.5px]", unread ? "text-ink" : "text-muted")}>
            {lm ? <>{c.kind !== "direct" && lm.user ? `${lm.user}: ` : ""}{lm.body}</> : <span className="italic">No messages yet</span>}
          </span>
          {unread && (
            <span className="bg-primary text-on-primary text-[12px] font-semibold px-1.5 min-w-[20px] h-[20px] leading-[20px] rounded-full text-center num shrink-0">
              {c.unread > 99 ? "99+" : c.unread}<span className="sr-only"> unread</span>
            </span>
          )}
        </span>
      </span>
    </button>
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

  // presence comes from the live hub at request time; refresh it periodically while connected
  const members = useQuery({ queryKey: ["chat-members", cid], queryFn: () => get<any[]>(`/chat/channels/${cid}/members`),
    refetchInterval: connected ? 60_000 : false });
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
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const readOnly = channel.kind === "announcement" && !has("announcements.post");
  const typingNames = Object.keys(typing).map((u) => memberById.get(Number(u))?.name).filter(Boolean);
  const isPinned = (m: any) => (pinned.data ? pinnedIds.has(m.id) : m.pinned);
  // "seen by" for my latest message
  const myLast = [...msgs].reverse().find((m) => m.user?.id === myId && !m.deleted);
  const seenBy = myLast ? receipts.filter((r) => r.last_read_message_id >= myLast.id).map((r) => r.user?.name) : [];
  const loadedIds = useMemo(() => new Set(msgs.map((m) => m.id)), [msgs]);
  const jumpTo = (id: number) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return;
    stick.current = false;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    setFlash(id);
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1600);
  };
  // Presence is only shown when it is known: from the members endpoint (live hub) while our own connection is up.
  const other = channel.kind === "direct" ? (members.data ?? []).find((u) => u.id === channel.other_user?.id) : null;
  const otherOnline: boolean | undefined = other && connected ? !!other.online : undefined;
  const onlineCount = connected && members.data ? members.data.filter((u) => u.online).length : null;

  return (
    <div className="flex-1 flex min-w-0">
      <div className="flex-1 flex flex-col min-w-0">
        <header className="min-h-[60px] py-2 border-b border-line px-5 flex items-center gap-3">
          {channel.kind === "direct" ? <Avatar name={channel.name} size={36} online={otherOnline} /> : (
            <span className="h-9 w-9 rounded-full bg-surface-2 border border-line inline-flex items-center justify-center text-muted shrink-0" aria-hidden>{groupIcon(channel.kind)}</span>
          )}
          <div className="flex-1 min-w-0">
            <h2 className="t-section truncate">{channel.name}</h2>
            <div className="text-[12.5px] text-muted truncate">
              {channel.kind === "direct"
                ? <>{otherOnline !== undefined && <>{otherOnline ? "Online" : "Offline"} · </>}{channel.other_user?.designation || "Direct message"}</>
                : <><span className="num">{channel.member_count}</span> members{onlineCount !== null && <> · <span className="num">{onlineCount}</span> online</>}</>}
              {channel.project_id && <> · <Link className="hover:underline text-ink" to={`/projects/${channel.project_id}`}>Open project</Link></>}
              {channel.task_id && <> · <Link className="hover:underline text-ink" to={`/tasks/${channel.task_id}`}>Open task</Link></>}
            </div>
          </div>
          <Button variant={side === "pinned" ? "default" : "ghost"} aria-pressed={side === "pinned"} icon={<Pin size={15} />}
            onClick={() => setSide(side === "pinned" ? "none" : "pinned")}>
            Pinned{pinned.data?.length ? <span className="num text-muted">{pinned.data.length}</span> : null}
          </Button>
          <Button variant={side === "members" ? "default" : "ghost"} aria-pressed={side === "members"} icon={<Users size={15} />}
            onClick={() => setSide(side === "members" ? "none" : "members")}>
            Members<span className="num text-muted">{channel.member_count}</span>
          </Button>
        </header>
        <div ref={scroller} onScroll={onScroll} className="flex-1 overflow-y-auto px-5 py-4" role="log" aria-live="polite" aria-label="Messages">
          {loading ? <Spinner /> : error ? <ErrorBox error={error} /> : (
            <div className="max-w-[980px]">
              {hasMore ? (
                <div className="text-center mb-3"><Button variant="ghost" loading={loadingOlder} onClick={loadOlder}>{loadingOlder ? "Loading…" : "Load earlier messages"}</Button></div>
              ) : msgs.length > 0 && <div className="text-center text-[12.5px] text-muted mb-4">Beginning of conversation</div>}
              {msgs.length === 0 && <Empty icon={<MessageSquarePlus size={22} />}>No messages yet. Say hello.</Empty>}
              {msgs.map((m, i) => {
                const prev = msgs[i - 1];
                const newDay = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
                const grouped = !newDay && prev && !prev.deleted && prev.user?.id === m.user?.id && !m.reply_to &&
                  new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60_000;
                return (
                  <Fragment key={m.id}>
                    {newDay && (
                      <div role="separator" aria-label={dayLabel(m.created_at)} className="flex items-center gap-3 my-4">
                        <span className="flex-1 border-t border-line" />
                        <span className="text-[12.5px] font-medium text-muted">{dayLabel(m.created_at)}</span>
                        <span className="flex-1 border-t border-line" />
                      </div>
                    )}
                    <MessageRow m={m} grouped={!!grouped} mine={m.user?.id === myId} pinned={isPinned(m)} myUsername={me?.user.username}
                      highlight={flash === m.id} pinBusy={pin.isPending && pin.variables === m.id}
                      onJump={m.reply_to && loadedIds.has(m.reply_to.id) ? () => jumpTo(m.reply_to.id) : undefined}
                      onPin={() => pin.mutate(m.id)} onDelete={() => setDeleteTarget(m)}
                      onReply={readOnly ? undefined : () => setReplyTo(m)} />
                  </Fragment>
                );
              })}
              {seenBy.length > 0 && <div className="text-right text-[12px] text-muted mt-1">Seen by {seenBy.join(", ")}</div>}
            </div>
          )}
        </div>
        <div className="h-6 px-5 text-[12.5px] text-muted flex items-center" aria-live="polite">
          {typingNames.length > 0 && `${typingNames.join(", ")} ${typingNames.length > 1 ? "are" : "is"} typing…`}
        </div>
        {readOnly ? (
          <div className="border-t border-line px-5 py-4 text-[13px] text-muted">Only authorized staff can post announcements.</div>
        ) : (
          <Composer cid={cid} members={members.data ?? []} replyTo={replyTo} clearReply={() => setReplyTo(null)}
            onSent={(m) => { stick.current = true; setMsgs((cur) => cur.some((x) => x.id === m.id) ? cur : [...cur, m]); }}
            onTyping={() => wsSend({ type: "typing", channel_id: cid })} />
        )}
      </div>
      {side !== "none" && (
        <aside className="w-72 shrink-0 border-l border-line flex flex-col min-h-0" aria-label={side === "pinned" ? "Pinned messages" : "Members"}>
          <div className="min-h-[60px] pl-4 pr-2 border-b border-line flex items-center justify-between">
            <h2 className="t-section">{side === "pinned" ? "Pinned messages" : "Members"}</h2>
            <IconButton label="Close panel" tipPos="left" onClick={() => setSide("none")}><X size={17} /></IconButton>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-1">
            {side === "members" && (members.isLoading ? <Spinner /> : members.error ? <ErrorBox error={members.error} /> : (
              <>
                {!connected && <p className="text-[12.5px] text-muted px-1 pb-2">Online status is hidden while live updates are disconnected.</p>}
                <ul className="space-y-1">
                  {(members.data ?? []).map((u) => (
                    <li key={u.id} className="flex items-center gap-2.5 px-1 py-1.5">
                      <Avatar name={u.name} size={32} online={connected ? !!u.online : undefined} />
                      <div className="flex-1 min-w-0">
                        <div className="truncate text-[13.5px]">{u.name}{u.id === myId && <span className="text-muted"> (you)</span>}</div>
                        <div className="truncate text-[12px] text-muted">
                          {connected && u.online && <span className="text-ok font-medium">Online · </span>}@{u.username}{u.designation ? ` · ${u.designation}` : ""}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ))}
            {side === "pinned" && (pinned.isLoading ? <Spinner /> : (pinned.data ?? []).length === 0 ? <Empty icon={<Pin size={20} />}>No pinned messages.</Empty> : (
              <ul className="space-y-2">
                {pinned.data!.map((m) => (
                  <li key={m.id} className="border border-line rounded-sm p-3 text-[13.5px]">
                    <div className="text-[12px] text-muted mb-1"><span className="text-ink font-medium">{m.user?.name}</span> · <span className="num">{fmtDateTime(m.created_at)}</span></div>
                    <div className="whitespace-pre-wrap break-words">{m.body}</div>
                    <div className="flex gap-1 mt-2">
                      {loadedIds.has(m.id) && <Button size="sm" variant="ghost" onClick={() => jumpTo(m.id)}>Show in conversation</Button>}
                      <Button size="sm" variant="ghost" icon={<PinOff size={13} />} loading={pin.isPending && pin.variables === m.id} onClick={() => pin.mutate(m.id)}>Unpin</Button>
                    </div>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </aside>
      )}
      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Delete message?" footer={<>
        <Button onClick={() => setDeleteTarget(null)}>Cancel</Button>
        <Button variant="danger" icon={<Trash2 size={15} />} loading={remove.isPending}
          onClick={() => remove.mutate(deleteTarget.id, { onSettled: () => setDeleteTarget(null) })}>Delete message</Button>
      </>}>
        <p>The message will be replaced with “Message deleted” for everyone in this conversation.</p>
        {deleteTarget?.body && <blockquote className="border-l-2 border-line-strong pl-3 text-muted text-[13.5px] line-clamp-4 whitespace-pre-wrap">{deleteTarget.body}</blockquote>}
      </Modal>
    </div>
  );
}

function renderBody(body: string, myUsername?: string) {
  const parts = body.split(/(@[\w.\-]+)/g);
  return parts.map((p, i) => p.startsWith("@")
    ? <span key={i} className={cx("font-semibold", p.slice(1).toLowerCase() === myUsername?.toLowerCase() && "bg-surface-2 px-0.5")}>{p}</span>
    : <Fragment key={i}>{p}</Fragment>);
}

function MessageRow({ m, grouped, mine, pinned, myUsername, highlight, pinBusy, onPin, onDelete, onReply, onJump }: {
  m: any; grouped: boolean; mine: boolean; pinned: boolean; myUsername?: string; highlight?: boolean; pinBusy?: boolean;
  onPin: () => void; onDelete: () => void; onReply?: () => void; onJump?: () => void;
}) {
  return (
    <div id={`msg-${m.id}`} className={cx("group relative flex gap-3 px-2 -mx-2 rounded-sm transition-colors hover:bg-surface focus-within:bg-surface",
      grouped ? "py-0.5" : "pt-2.5 pb-0.5 mt-1", highlight && "!bg-warn-bg")}>
      <div className="w-8 shrink-0">
        {grouped
          ? <span className="block pt-0.5 text-[12px] leading-[21px] text-muted num opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" aria-hidden>{fmtTime(m.created_at)}</span>
          : <Avatar name={m.user?.name} size={32} />}
      </div>
      <div className="flex-1 min-w-0">
        {!grouped ? (
          <div className="flex items-baseline gap-2">
            <span className="font-semibold text-[14px]">{m.user?.name ?? "—"}{mine && <span className="sr-only"> (you)</span>}</span>
            <time className="text-[12px] text-muted num" dateTime={m.created_at} title={fmtDateTime(m.created_at)}>{fmtTime(m.created_at)}</time>
            {m.edited_at && <span className="text-[12px] text-muted">(edited)</span>}
          </div>
        ) : <span className="sr-only">{m.user?.name} at {fmtTime(m.created_at)}:</span>}
        {m.reply_to && (() => {
          const inner = (
            <>
              <Reply size={13} className="shrink-0 mt-0.5 -scale-x-100" aria-hidden />
              <span className="min-w-0 truncate"><span className="font-medium text-ink">Reply to {m.reply_to.user}</span> · {m.reply_to.body}</span>
            </>
          );
          return onJump
            ? <button type="button" onClick={onJump} className="flex gap-1.5 items-start max-w-full text-left border-l-2 border-line-strong pl-2 my-1 text-[12.5px] text-muted hover:text-ink">{inner}</button>
            : <div className="flex gap-1.5 items-start border-l-2 border-line-strong pl-2 my-1 text-[12.5px] text-muted">{inner}</div>;
        })()}
        {m.reply_to_id && !m.reply_to && (
          <div className="flex gap-1.5 items-center border-l-2 border-line pl-2 my-1 text-[12.5px] text-muted italic"><Reply size={13} className="-scale-x-100" aria-hidden />Reply to a message that is no longer available</div>
        )}
        {m.deleted ? <div className="text-muted italic text-[13px]">Message deleted</div> : (
          <div className="whitespace-pre-wrap break-words text-[14px] leading-[1.5]">{renderBody(m.body, myUsername)}</div>
        )}
        {!m.deleted && (m.attachments ?? []).length > 0 && (
          <div className="flex flex-wrap gap-2 mt-1.5">
            {m.attachments.map((a: any) => (
              <span key={a.file_id} className="inline-flex items-center gap-1.5 border border-line rounded-sm pl-2 pr-1 h-8 text-[13px] bg-bg max-w-full">
                <Paperclip size={13} className="text-muted shrink-0" aria-hidden />
                {a.has_access ? <Link to={`/files?file=${a.file_id}`} className="hover:underline truncate">{a.name}</Link> : <span className="text-muted truncate">{a.name}</span>}
                {a.can_download && <IconButton label={`Download ${a.name}`} className="h-7 w-7" onClick={() => download(`/files/${a.file_id}/download`)}><Download size={13} /></IconButton>}
              </span>
            ))}
          </div>
        )}
        {pinned && !m.deleted && <div className="mt-1"><Badge icon={<Pin size={11} aria-hidden />}>Pinned</Badge></div>}
      </div>
      {!m.deleted && (
        <div className="absolute -top-3 right-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex items-center bg-bg border border-line-strong rounded-sm shadow-sm">
          {onReply && <IconButton label="Reply" className="h-8 w-8" onClick={onReply}><Reply size={15} /></IconButton>}
          <IconButton label={pinned ? "Unpin" : "Pin"} className="h-8 w-8" disabled={pinBusy} onClick={onPin}>{pinned ? <PinOff size={15} /> : <Pin size={15} />}</IconButton>
          {mine && <IconButton label="Delete message" tipPos="left" className="h-8 w-8 !text-danger" onClick={onDelete}><Trash2 size={15} /></IconButton>}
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
  const canSend = !!(body.trim() || files.length) && !sendM.isPending;
  return (
    <div className="border-t border-line px-5 py-3 space-y-2 relative">
      {replyTo && (
        <div className="flex items-center gap-2 text-[12.5px] text-muted border-l-2 border-line-strong pl-2">
          <Reply size={13} className="-scale-x-100 shrink-0" aria-hidden />
          <span className="flex-1 truncate">Replying to <span className="font-medium text-ink">{replyTo.user?.name}</span>: {replyTo.body}</span>
          <IconButton label="Cancel reply" tipPos="left" className="h-8 w-8" onClick={clearReply}><X size={15} /></IconButton>
        </div>
      )}
      {attach && (
        <div className="border border-line rounded-sm p-3">
          <div className="text-[13px] font-medium mb-1.5">Link files you can access</div>
          <FilePicker value={files} onChange={setFiles} />
          <div className="text-[12.5px] text-muted mt-1.5">Members without access to a file will see it as restricted.</div>
        </div>
      )}
      {!attach && files.length > 0 && (
        <div className="text-[12.5px] text-muted flex items-center gap-1.5"><Paperclip size={13} aria-hidden />{files.length} {files.length === 1 ? "file" : "files"} attached
          <button type="button" className="underline hover:text-ink" onClick={() => setAttach(true)}>Edit</button></div>
      )}
      {candidates.length > 0 && (
        <ul className="absolute bottom-full left-5 mb-1 w-72 bg-bg border border-line-strong rounded-sm shadow-md z-10 py-1" role="listbox" aria-label="Mention suggestions">
          {candidates.map((u, i) => (
            <li key={u.id} role="option" aria-selected={i === hi}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(u); }}
                className={cx("w-full text-left px-3 h-9 text-[13.5px] flex items-center gap-2", i === hi ? "bg-surface-2" : "hover:bg-surface")}>
                <Avatar name={u.name} size={22} /><span className="font-semibold">@{u.username}</span><span className="text-muted truncate">{u.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <span id="composer-help" className="sr-only">Enter sends the message. Shift+Enter adds a new line. Type @ to mention someone.</span>
      <div className="flex gap-2 items-end">
        <IconButton label={attach ? "Hide file picker" : "Attach files"} aria-pressed={attach} className={cx("border shrink-0", attach ? "border-line-strong bg-surface" : "border-transparent")}
          onClick={() => setAttach(!attach)}><Paperclip size={17} /></IconButton>
        <textarea ref={ta} aria-label="Message" placeholder="Write a message… (@ to mention)"
          title="Enter to send, Shift+Enter for a new line, @ to mention someone" aria-describedby="composer-help"
          className="w-full px-3 py-2 border border-line-strong rounded-sm bg-bg text-[14px] min-h-[40px] max-h-40 flex-1 placeholder:text-muted" rows={1} value={body}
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
        <Button variant="primary" className="h-10" icon={<Send size={15} />} disabled={!body.trim() && !files.length} loading={sendM.isPending} onClick={() => sendM.mutate()}>Send</Button>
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
    <Modal open={open} onClose={onClose} title="New direct message" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!uid} loading={m.isPending} onClick={() => m.mutate()}>Open conversation</Button></>}>
      <Field label="Colleague" required><UserSelect value={uid} onChange={setUid} exclude={me ? [me.user.id] : []} /></Field>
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
    <Modal open={open} onClose={onClose} title="New group conversation" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!ready} loading={m.isPending} onClick={() => m.mutate()}>Create</Button></>}>
      <Field label="Name" required><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={160} /></Field>
      {has("employees.manage") && (
        <Field label="Type"><Select value={kind} onChange={(e) => setKind(e.target.value)} options={[{ value: "group", label: "Group" }, { value: "department", label: "Department channel" }]} /></Field>
      )}
      {kind === "department" && (
        <Field label="Department" required hint="Everyone in the department is added automatically.">
          <Select value={dep ?? ""} onChange={(e) => setDep(e.target.value ? Number(e.target.value) : null)} options={(deps.data ?? []).map((d) => ({ value: d.id, label: d.name }))} placeholder="Select department…" />
        </Field>
      )}
      <Field label={kind === "department" ? "Additional members" : "Members"}>
        <MultiUserSelect value={users} onChange={setUsers} filter={(u) => u.id !== me?.user.id} />
      </Field>
      <p className="text-[12.5px] text-muted">Task conversations are started from the task page.</p>
    </Modal>
  );
}
