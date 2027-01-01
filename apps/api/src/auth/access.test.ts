import { expect, test } from "bun:test";
import { createApp } from "../app";
import type { ResolveViewer } from "./viewer";

function appFor(admin: boolean | null) {
  const resolveViewer: ResolveViewer = async () => (admin === null ? null : { accountId: null, name: "Test", admin });
  return createApp(undefined, { resolveViewer });
}

const adminPaths = [
  ["GET", "/api/products"],
  ["POST", "/api/products"],
  ["POST", "/api/products/import-photo"],
  ["DELETE", "/api/products/00000000-0000-4000-8000-000000000000"],
  ["GET", "/api/products/tags"],
  ["GET", "/api/stock-counts"],
  ["POST", "/api/stock-purchases"],
  ["GET", "/api/stock-purchases/id/images"],
  ["GET", "/api/stock-purchases/id/images/image"],
  ["PUT", "/api/stock-purchases/id/images/image"],
  ["POST", "/api/stock-purchases/id/images"],
  ["GET", "/api/liquor"],
  ["GET", "/api/valuation"],
  ["GET", "/api/history"],
  ["GET", "/api/records"],
  ["GET", "/api/notification-settings"],
  ["PUT", "/api/notification-settings"],
] as const;

test("requires sign-in for availability and every admin area", async () => {
  const app = appFor(null);
  for (const [method, path] of [["GET", "/api/products/fridge"], ["GET", "/api/products/fridge?barcode=0012"], ...adminPaths] as const) {
    const response = await app.request(path, { method });
    expect({ path, status: response.status }).toEqual({ path, status: 401 });
    expect(await response.json()).toMatchObject({ code: "SIGN_IN_REQUIRED" });
  }
});

test("lets a signed-in member see availability but nothing else", async () => {
  const app = appFor(false);
  // Past the access check, the fridge reaches the missing test database.
  const fridge = await app.request("/api/products/fridge");
  expect(fridge.status).toBe(503);
  expect(fridge.headers.get("Cache-Control")).toBe("no-store");
  expect((await app.request("/api/products/fridge?barcode=0012")).status).toBe(503);
  for (const [method, path] of adminPaths) {
    const response = await app.request(path, { method });
    expect({ path, status: response.status }).toEqual({ path, status: 403 });
    expect(await response.json()).toMatchObject({ code: "ADMIN_REQUIRED" });
  }
});

test("lets an admin through to every admin area", async () => {
  const app = appFor(true);
  for (const [method, path] of adminPaths) {
    const response = await app.request(path, { method });
    expect({ path, status: response.status }).toEqual({ path, status: 503 });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  }
});

test("keeps the health check public", async () => {
  const app = createApp(undefined, { resolveViewer: async () => null, release: { version: "1.2.3", environment: "staging" } });
  const response = await app.request("/api/health");

  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ status: "unavailable", version: "1.2.3", environment: "staging" });
});

test("fails closed for API paths added later", async () => {
  expect((await appFor(null).request("/api/new-inventory-area")).status).toBe(401);
  expect((await appFor(false).request("/api/new-inventory-area")).status).toBe(403);
});
