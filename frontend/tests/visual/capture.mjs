// Captures the UI review screenshots (1440×900) from a running local demo instance.
// Usage (from frontend/):  node tests/visual/capture.mjs <out-dir> [width] [height]
// Needs the demo data loaded at STUDIOOS_CAPTURE_URL (default http://127.0.0.1:8780); credentials are read from
// STUDIOOS_CAPTURE_CONFIG (default the local, git-ignored .data/configuration folder — nothing is printed or written to the screenshots folder
// except images). Absolute local paths are masked.
import { chromium } from "@playwright/test";
import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(process.cwd(), "..");
const out = resolve(process.argv[2] ?? "../docs/screenshots") + "/";
const W = Number(process.argv[3] ?? 1440), H = Number(process.argv[4] ?? 900);
mkdirSync(out, { recursive: true });
const cfg = (process.env.STUDIOOS_CAPTURE_CONFIG ?? root + "/.data/configuration") + "/";
const admin = Object.fromEntries(readFileSync(cfg + "local-admin-credentials.txt", "utf8").split("\n")
  .filter((l) => l.includes(": ")).map((l) => l.split(": ")));
const demo = JSON.parse(readFileSync(cfg + "demo-credentials.json", "utf8"));
const junior = demo.find((d) => d.username === "demo.junior");
const B = process.env.STUDIOOS_CAPTURE_URL ?? "http://127.0.0.1:8780";
const browser = await chromium.launch();
const mask = (page) => [page.locator("text=/\\/Users\\//"), page.locator("text=/[A-Z]:\\\\Users\\\\/")];

async function session(user, pw) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(B + "/login");
  await page.getByLabel(/^Username/).fill(user);
  await page.getByLabel(/^Password/).fill(pw);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}
async function shot(page, path, name, wait = 1200) {
  await page.goto(B + path);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(wait);
  await page.screenshot({ path: out + name + ".png", mask: mask(page) });
  const errs = await page.locator("text=/Something went wrong|Unexpected Application Error/").count();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  console.log(name, errs ? "ERROR-ON-PAGE" : "ok", overflow ? "HORIZONTAL-OVERFLOW" : "");
}
{
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const p = await ctx.newPage(); await p.goto(B + "/login"); await p.waitForTimeout(500);
  await p.screenshot({ path: out + "01-login.png" }); console.log("01-login ok");
}
const a = await session(admin.username, admin.password);
const projects = await (await a.request.get(B + "/api/projects")).json();
const items = Array.isArray(projects) ? projects : projects.items;
const resi = items.find((p) => p.code === "PRJ-2026-D04") ?? items[0];
await shot(a, "/", "02-admin-dashboard");
await shot(a, "/projects", "04-projects");
await shot(a, `/projects/${resi.id}`, "05-project-workspace");
await shot(a, `/projects/${resi.id}?tab=timeline`, "06-timeline");
await shot(a, "/files", "08-file-explorer");
await shot(a, "/employees", "10-employee-management");
await shot(a, "/calendar", "11-calendar");
await shot(a, "/approvals", "12-approvals");
await shot(a, "/settings", "13-settings");
const j = await session(junior.username, junior.password);
await shot(j, "/", "03-employee-dashboard");
await shot(j, "/my-tasks", "07-tasks");
await shot(j, "/messenger", "09-messenger", 1800);
await browser.close();
