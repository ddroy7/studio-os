import { expect, test, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";

// Runs against a throwaway server/data folder started by playwright.config.ts.
// Passwords are generated per run and never written anywhere.
const adminPw = "E2e-" + randomBytes(9).toString("base64url");
const empPw = "Emp-" + randomBytes(9).toString("base64url");
let tempPw = "";

test.describe.configure({ mode: "serial" });

async function login(page: Page, user: string, pw: string) {
  await page.goto("/login");
  await page.getByLabel(/^Username/).fill(user);
  await page.getByLabel(/^Password/).fill(pw);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function loginOk(page: Page, user: string, pw: string) {
  await login(page, user, pw);
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

test("first-run setup wizard creates the super administrator", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("First-run setup")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled(); // company name is required
  await page.getByLabel(/^Company or studio name/).fill("E2E Example Studio");
  await page.getByRole("button", { name: "Continue" }).click(); // welcome
  await page.getByRole("button", { name: /Main office server/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel(/^Full name/).fill("E2E Administrator");
  await page.getByLabel(/^Username/).fill("e2e.admin");
  await page.getByLabel(/^Password/).fill(adminPw);
  await page.getByLabel(/^Confirm password/).fill(adminPw);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click(); // storage
  await page.getByRole("button", { name: "Continue" }).click(); // project folders (skip)
  await page.getByRole("button", { name: "Review" }).click(); // network: localhost default
  await expect(page.getByText("This computer only")).toBeVisible();
  await page.getByRole("button", { name: "Complete setup" }).click();
  await expect(page.getByText("Setup complete.")).toBeVisible();
  await page.getByRole("button", { name: "Open the dashboard" }).click();
  await expect(page.getByRole("link", { name: "Storage Management" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Backup and Restore" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Main navigation" }).getByText("E2E Example Studio")).toBeVisible();
});

test("administrator creates an employee with a one-time temporary password", async ({ page }) => {
  await loginOk(page, "e2e.admin", adminPw);
  await page.goto("/employees?new=1");
  await page.getByLabel(/^Full name/).fill("E2E Junior Architect");
  const acct = page.getByText("Create a login account for this employee");
  if (!(await page.getByLabel(/^Username/).isVisible().catch(() => false))) await acct.click();
  await page.getByLabel(/^Username/).fill("e2e.junior");
  await page.getByRole("button", { name: "Create employee" }).click();
  await expect(page.getByText(/Temporary password — shown once/)).toBeVisible();
  tempPw = (await page.locator("code.select-all").first().innerText()).trim();
  expect(tempPw.length).toBeGreaterThanOrEqual(10);
});

test("employee must change the temporary password and sees only employee modules", async ({ page }) => {
  await loginOk(page, "e2e.junior", tempPw);
  await expect(page).toHaveURL(/\/account/);
  await page.getByLabel(/^Temporary password/).fill(tempPw);
  await page.getByLabel(/^New password/).fill(empPw);
  await page.getByLabel(/^Confirm new password/).fill(empPw);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page).not.toHaveURL(/force=1/, { timeout: 10_000 });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "My Tasks", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Storage Management" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "User Management" })).toHaveCount(0);
  await page.goto("/settings");
  await expect(page.getByText("Not available")).toBeVisible();
  // the backend refuses too, not just the UI
  const r = await page.request.get("/api/users");
  expect(r.status()).toBe(403);
});

test("signing out ends the session", async ({ page }) => {
  await loginOk(page, "e2e.junior", empPw);
  await expect(page.getByRole("link", { name: "My Tasks", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  const r = await page.request.get("/api/auth/me");
  expect(r.status()).toBe(401);
});

test("wrong password is rejected with a readable message", async ({ page }) => {
  await login(page, "e2e.junior", "definitely-wrong-pw");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("sidebar groups, collapse state and density preference are remembered (v0.1.1)", async ({ page }) => {
  await loginOk(page, "e2e.admin", adminPw);
  const nav = page.getByRole("complementary", { name: "Main navigation" });
  for (const s of ["Workspace", "Communication", "People", "Management", "System"])
    await expect(page.getByRole("button", { name: new RegExp(`^${s}`, "i") })).toBeVisible();
  // collapse a section, reload, still collapsed
  await page.getByRole("button", { name: /^People/i }).click();
  await expect(nav.getByRole("link", { name: "Attendance", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(nav.getByRole("link", { name: "Attendance", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /^People/i }).click();
  await expect(nav.getByRole("link", { name: "Attendance", exact: true })).toBeVisible();
  // icon-only sidebar keeps accessible names and survives reload
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  await expect(nav.getByRole("link", { name: /^File Explorer/ })).toBeVisible();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  // density
  await page.goto("/account");
  await page.getByRole("radio", { name: "Compact" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await page.getByRole("radio", { name: "Comfortable" }).click();
  // counters come from the server and are numbers only for the signed-in user
  const c = await (await page.request.get("/api/nav/counts")).json();
  expect(Object.keys(c).sort()).toEqual(["approvals", "messenger", "my_tasks", "transfers"]);
});
