import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

/** Single shared WebSocket with automatic reconnection. Components subscribe to events by type. */
type Listener = (msg: any) => void;

type LiveCtx = {
  connected: boolean;
  on: (type: string, fn: Listener) => () => void;
  send: (msg: any) => void;
  reconnects: number;
};

const Ctx = createContext<LiveCtx>(null as any);

export function LiveProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const wsRef = useRef<WebSocket | null>(null);
  const listeners = useRef(new Map<string, Set<Listener>>());
  const [connected, setConnected] = useState(false);
  const [reconnects, setReconnects] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let attempt = 0;
    let timer: any;
    let ping: any;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${location.host}/api/ws`);
      wsRef.current = ws;
      ws.onopen = () => {
        if (attempt > 0) setReconnects((n) => n + 1);
        attempt = 0;
        setConnected(true);
        ping = setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ type: "ping" })), 25000);
      };
      ws.onmessage = (ev) => {
        let msg: any;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        listeners.current.get(msg.type)?.forEach((fn) => fn(msg));
        listeners.current.get("*")?.forEach((fn) => fn(msg));
      };
      ws.onclose = () => {
        setConnected(false);
        clearInterval(ping);
        if (stopped) return;
        attempt += 1;
        timer = setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(attempt, 4)));
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(ping);
      wsRef.current?.close();
    };
  }, [enabled]);

  const on = (type: string, fn: Listener) => {
    if (!listeners.current.has(type)) listeners.current.set(type, new Set());
    listeners.current.get(type)!.add(fn);
    return () => listeners.current.get(type)!.delete(fn);
  };
  const send = (msg: any) => {
    if (wsRef.current?.readyState === 1) wsRef.current.send(JSON.stringify(msg));
  };
  return <Ctx.Provider value={{ connected, on, send, reconnects }}>{children}</Ctx.Provider>;
}

export const useLive = () => useContext(Ctx);

export function useLiveEvent(type: string, fn: Listener) {
  const { on } = useLive();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => on(type, (m) => ref.current(m)), [type]); // eslint-disable-line react-hooks/exhaustive-deps
}
