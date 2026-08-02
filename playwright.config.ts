import process from "node:process";
import { defineConfig, devices } from "@playwright/test";

const PLAYGROUND = "http://localhost:5180";
const RELAY_PORT = 5200;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "list" : [["list"]],
  use: {
    baseURL: PLAYGROUND,
    viewport: { width: 800, height: 600 },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `RELAY_PORT=${RELAY_PORT} node e2e/relay.mjs`,
      url: `http://localhost:${RELAY_PORT}/health`,
      reuseExistingServer: !process.env.CI,
      stdout: "pipe",
    },
    {
      command: "pnpm build && pnpm -F playground dev --port 5180 --strictPort",
      url: PLAYGROUND,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
