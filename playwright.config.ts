import { defineConfig } from "@playwright/test";

const database = process.env.TEST_DATABASE_URL;
if (!database) throw new Error("Run the browser tests with bun run test:e2e");
const baseURL = "http://127.0.0.1:4173";
const api = "http://127.0.0.1:3411";

export default defineConfig({
  testDir: "apps/web/browser-tests",
  testMatch: "**/*.e2e.ts",
  use: { baseURL, trace: "retain-on-failure" },
  webServer: [
    {
      command: "bun apps/api/src/browser-test-server.ts",
      url: api + "/api/health",
      env: { NODE_ENV: "test", ENVIRONMENT: "test", APP_ORIGIN: baseURL, TEST_DATABASE_URL: database, PORT: "3411" },
    },
    {
      command: "bun --bun run --cwd apps/web vite preview --host 127.0.0.1 --port 4173 --strictPort",
      url: baseURL,
      env: { VITE_API_PROXY_TARGET: api },
    },
  ],
});
