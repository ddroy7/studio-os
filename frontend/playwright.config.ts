import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Every run uses a brand-new, throwaway data folder: real office data is never touched.
const dataDir = process.env.STUDIOOS_E2E_DATA ?? mkdtempSync(join(tmpdir(), "studioos-e2e-"));
const py = process.env.STUDIOOS_PYTHON ?? (process.platform === "win32" ? "..\\.venv\\Scripts\\python.exe" : "../.venv/bin/python");
const port = 8791;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: {
    command: `${process.env.CI ? "python" : py} -m app.server --port ${port}`,
    cwd: "../backend",
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { STUDIOOS_DATA_DIR: dataDir },
  },
});
