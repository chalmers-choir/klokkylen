import { defineConfig } from "@playwright/test";

const database = process.env.BROWSER_DATABASE_URL;
if (!database) throw new Error("Set BROWSER_DATABASE_URL to a disposable local database");
const baseURL = "http://127.0.0.1:4173";
const api = "http://127.0.0.1:3411";

export default defineConfig({
  testDir: "apps/web/browser-tests",
  testMatch: "**/*.e2e.ts",
  use: { baseURL, trace: "retain-on-failure" },
  webServer: [
    {
      command: "bun apps/api/src/main.ts",
      url: api + "/api/health",
      env: { DATABASE_URL: database, NODE_ENV: "development", KLOKKYLEN_LOCAL_SIGN_IN: "true", API_PORT: "3411" },
    },
    {
      command: "bun --bun run --cwd apps/web vite preview --host 127.0.0.1 --port 4173 --strictPort",
      url: baseURL,
      env: { VITE_API_PROXY_TARGET: api },
    },
  ],
});
