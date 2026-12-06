import { describe, expect, it } from "vitest";
import { cx, fmtDateTime, fmtMoney, fmtSize, titleCase } from "../../src/components/ui";
import { qs } from "../../src/services/api";
import { NAV, visibleNav } from "../../src/layouts/nav";

describe("formatting helpers", () => {
  it("formats sizes in binary units", () => {
    expect(fmtSize(0)).toBe("—");
    expect(fmtSize(512)).toBe("512 B");
    expect(fmtSize(1536)).toBe("1.5 KB");
    expect(fmtSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });
  it("shows office time in Asia/Dhaka regardless of browser zone", () => {
    expect(fmtDateTime("2026-01-01T00:00:00Z")).toContain("06:00");
  });
  it("formats money and titles", () => {
    expect(fmtMoney(null)).toBe("—");
    expect(fmtMoney(150000)).toBe("BDT 1,50,000");
    expect(titleCase("revision_required")).toBe("Revision Required");
    expect(cx("a", false, null, "b")).toBe("a b");
  });
  it("builds query strings without empty values", () => {
    expect(qs({ a: 1, b: "", c: undefined, d: false, e: "x y" })).toBe("?a=1&e=x+y");
    expect(qs({})).toBe("");
  });
});

describe("navigation visibility", () => {
  const all = NAV.flatMap((s) => s.items.map((i) => i.to));
  it("hides administrative modules from an employee", () => {
    const items = visibleNav(() => false).flatMap((s) => s.items.map((i) => i.to));
    for (const p of ["/users", "/storage", "/backup", "/settings", "/activity", "/clients"]) expect(items).not.toContain(p);
    expect(items).toContain("/my-tasks");
    expect(items).toContain("/files");
  });
  it("shows everything to a super administrator", () => {
    const items = visibleNav(() => true).flatMap((s) => s.items.map((i) => i.to));
    expect(items.length).toBe(all.length);
  });
  it("drops sections that become empty", () => {
    const sections = visibleNav(() => false).map((s) => s.section);
    expect(sections).not.toContain("SYSTEM");
  });
});
