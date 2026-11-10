import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests run the production build in the local Workers runtime, against a blank
 * install in a throwaway state directory (or VIGNETTE_STATE, which the upgrade test points at
 * data made by the previous release). See RELEASING.md.
 */
process.env.VIGNETTE_STATE ??= mkdtempSync(join(tmpdir(), "vignette-e2e-"));
const port = 4173;

export default defineConfig({
  testDir: ".",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
    // A browser of your own, when Playwright's isn't installed (`vp exec playwright install chromium`).
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: `vp build && vp preview --port ${port} --strictPort`,
    url: `http://localhost:${port}/`,
    cwd: resolve(import.meta.dirname, ".."),
    reuseExistingServer: false,
    timeout: 180_000,
    env: { VIGNETTE_STATE: process.env.VIGNETTE_STATE },
  },
});
