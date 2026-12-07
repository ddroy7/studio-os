/** Thin fetch wrapper: same-origin cookies, CSRF header on unsafe methods, readable errors. */

let csrfToken = "";
export function setCsrf(token: string) {
  csrfToken = token;
}

export class ApiError extends Error {
  status: number;
  detail: any;
  constructor(status: number, detail: any) {
    super(typeof detail === "string" ? detail : detail?.message ?? JSON.stringify(detail));
    this.status = status;
    this.detail = detail;
  }
}

type Opts = { method?: string; body?: any; form?: FormData; signal?: AbortSignal };

export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form ? "POST" : "GET");
  const headers: Record<string, string> = {};
  if (method !== "GET" && method !== "HEAD") headers["x-csrf-token"] = csrfToken;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(path.startsWith("/api") ? path : `/api${path}`, {
    method, headers, body, credentials: "same-origin", signal: opts.signal,
  });
  if (!res.ok) {
    let detail: any = res.statusText;
    try {
      const j = await res.json();
      detail = j.detail ?? j;
    } catch {
      /* ignore */
    }
    if (res.status === 401 && !path.includes("/auth/")) window.dispatchEvent(new Event("studioos:unauthorized"));
    throw new ApiError(res.status, detail);
  }
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) return res.json();
  return (await res.text()) as any;
}

export const get = <T = any>(p: string) => api<T>(p);
export const post = <T = any>(p: string, body: any = {}) => api<T>(p, { method: "POST", body });
export const patch = <T = any>(p: string, body: any) => api<T>(p, { method: "PATCH", body });
export const put = <T = any>(p: string, body: any) => api<T>(p, { method: "PUT", body });
export const del = <T = any>(p: string) => api<T>(p, { method: "DELETE" });
export const upload = <T = any>(p: string, form: FormData) => api<T>(p, { method: "POST", form });

/** Build a query string, skipping empty values. */
export function qs(params: Record<string, any>): string {
  const u = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "" && v !== false) u.set(k, String(v));
  });
  const s = u.toString();
  return s ? `?${s}` : "";
}

/** Trigger a browser download for an authenticated GET endpoint (cookies are sent automatically). */
export function download(path: string) {
  const a = document.createElement("a");
  a.href = path.startsWith("/api") ? path : `/api${path}`;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function errMsg(e: unknown): string {
  if (e instanceof ApiError) {
    if (typeof e.detail === "object" && e.detail?.items) return `${e.detail.message} ${e.detail.items.join("; ")}`;
    return e.message;
  }
  return (e as Error)?.message ?? String(e);
}
