import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, errMsg, setCsrf } from "../../src/services/api";

afterEach(() => vi.unstubAllGlobals());

function mockFetch(status: number, body: any) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("api client", () => {
  it("sends the CSRF token only on unsafe methods", async () => {
    setCsrf("tok123");
    const f = mockFetch(200, { ok: true });
    await api("/projects");
    expect((f.mock.calls[0] as any)[1].headers["x-csrf-token"]).toBeUndefined();
    await api("/projects", { method: "POST", body: { name: "x" } });
    const init = (f.mock.calls[1] as any)[1];
    expect(init.headers["x-csrf-token"]).toBe("tok123");
    expect(init.credentials).toBe("same-origin");
    expect((f.mock.calls[1] as any)[0]).toBe("/api/projects");
  });
  it("raises readable errors with structured details", async () => {
    mockFetch(409, { detail: { code: "recipient_access", message: "Some recipients cannot open these files.", items: ["A → x.pdf"] } });
    const err = await api("/transfers", { method: "POST", body: {} }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(409);
    expect(errMsg(err)).toContain("A → x.pdf");
  });
  it("broadcasts an unauthorized event on 401 outside auth endpoints", async () => {
    mockFetch(401, { detail: "Not authenticated" });
    const seen = vi.fn();
    window.addEventListener("studioos:unauthorized", seen);
    await api("/projects").catch(() => null);
    expect(seen).toHaveBeenCalled();
  });
});
