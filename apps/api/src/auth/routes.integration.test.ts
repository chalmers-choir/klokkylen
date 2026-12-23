import { afterAll, expect, test } from "bun:test";
import { accessWith } from ".";
import { createApp } from "../app";
import { testDatabase } from "../db/test-database";

const client = testDatabase();
afterAll(async () => client.end());

const localApp = () => createApp(client, accessWith(client, { hub: undefined, localSignIn: true }));

async function signInLocally(app: ReturnType<typeof localApp>, role: string) {
  const response = await app.request("/api/auth/dev/sign-in", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  return { response, headers: cookie ? { cookie } : undefined };
}

test("local sign-in issues real sessions for the local admin and member", async () => {
  const app = localApp();
  expect(await (await app.request("/api/auth/methods")).json()).toEqual({ hub: false, local: true });

  const admin = await signInLocally(app, "admin");
  expect(admin.response.status).toBe(200);
  expect(await (await app.request("/api/auth/session", { headers: admin.headers })).json()).toEqual({
    accountId: expect.any(String),
    name: "Lokal admin",
    admin: true,
    renewalRequired: false,
  });
  expect((await app.request("/api/liquor", { headers: admin.headers })).status).toBe(200);

  const member = await signInLocally(app, "member");
  expect(await (await app.request("/api/auth/session", { headers: member.headers })).json()).toEqual({
    accountId: expect.any(String),
    name: "Lokal medlem",
    admin: false,
    renewalRequired: false,
  });
  expect((await app.request("/api/products/fridge", { headers: member.headers })).status).toBe(200);
  expect((await app.request("/api/liquor", { headers: member.headers })).status).toBe(403);

  expect((await app.request("/api/auth/sign-out", { method: "POST", headers: member.headers })).status).toBe(204);
  expect((await app.request("/api/auth/session", { headers: member.headers })).status).toBe(401);
  expect((await signInLocally(app, "owner")).response.status).toBe(400);
});

test("local sign-in is absent unless enabled", async () => {
  const app = createApp(client, accessWith(client, { hub: undefined, localSignIn: false }));
  expect(await (await app.request("/api/auth/methods")).json()).toEqual({ hub: false, local: false });
  expect((await signInLocally(app, "admin")).response.status).toBe(404);
  expect((await app.request("/api/auth/sign-in")).status).toBe(503);
  expect((await app.request("/api/products/fridge")).status).toBe(401);
});
