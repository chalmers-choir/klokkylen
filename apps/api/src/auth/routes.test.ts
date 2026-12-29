import { expect, test } from "bun:test";
import { createAuthCookies } from "@chalmers-choir/auth";
import { createAccess, localSignInEnabled } from ".";
import { createApp } from "../app";
import { configureHub, type HubSignIn } from "./hub";
import { authRoutes, localPath } from "./routes";
import type { Sessions } from "./sessions";

test("enables local sign-in only in development against the local database", () => {
  const local = "postgres://klokkylen:development-only@127.0.0.1:5547/klokkylen";
  const opted = { NODE_ENV: "development", KLOKKYLEN_LOCAL_SIGN_IN: "true" };
  expect(localSignInEnabled({ ...opted, DATABASE_URL: local })).toBe(true);
  expect(localSignInEnabled({ ...opted, NODE_ENV: "production", DATABASE_URL: local })).toBe(false);
  expect(localSignInEnabled({ NODE_ENV: "development", DATABASE_URL: local })).toBe(false);
  expect(() => localSignInEnabled({ ...opted, DATABASE_URL: "postgres://klokkylen:x@db.example.com/klokkylen" })).toThrow();
  expect(() => localSignInEnabled({ ...opted, DATABASE_URL: "postgres://klokkylen:x@127.0.0.1/klokkylen_test" })).toThrow();
  expect(() => localSignInEnabled(opted)).toThrow();
});

test("without a database nobody can sign in", async () => {
  const app = createApp(undefined, createAccess(undefined, { NODE_ENV: "test" }, configureHub({ NODE_ENV: "test" })));
  expect((await app.request("/api/auth/session")).status).toBe(401);
  expect((await app.request("/api/products/fridge")).status).toBe(401);
});

test("returns only to a same-origin path after sign-in", () => {
  expect(localPath("/admin/history/events?range=all")).toBe("/admin/history/events?range=all");
  expect(localPath("/admin/products.v2")).toBe("/admin/products.v2");
  for (const unsafe of [undefined, "", "admin", "//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "https://evil.test"]) {
    expect(localPath(unsafe)).toBe("/");
  }
});

test("Hub login cookie is bound to the app, state and return path; callbacks clear it", async () => {
  const cookies = createAuthCookies({ origin: new URL("https://app.test"), cookieSecret: "x".repeat(32), repository: "klokkylen" });
  const transaction = { verifier: "a".repeat(43), state: "b".repeat(43), nonce: "c".repeat(43), startedAt: Date.now() };
  let exchanges = 0;
  const hub: HubSignIn = {
    begin: async () => ({ authorization: new URL("https://hub.test/authorize"), transaction }),
    finish: async (_search, supplied) => {
      expect(supplied).toEqual(transaction);
      exchanges++;
      return {
        issuer: "https://hub.test",
        subject: "member",
        displayName: null,
        hubAccessToken: "synthetic",
        hubTokenExpiresAt: new Date(Date.now() + 60_000),
        admin: false,
      };
    },
    fetchUserInfo: async () => ({}),
    cookies,
    issuer: "https://hub.test",
    secure: true,
  };
  const sessions = {
    cookieName: cookies.name("session"),
    end: async () => {},
    issue: async () => ({
      token: "a".repeat(43),
      cookieValue: "synthetic-session",
      expiresAt: new Date(Date.now() + 600_000),
      accountId: "test",
    }),
  } as unknown as Sessions;
  const routes = authRoutes({ sessions, hub, localSignIn: false });
  const start = await routes.request("/sign-in?returnTo=/admin/history.v2");
  expect(start.status).toBe(303);
  const login = start.headers.get("set-cookie")!.split(";")[0]!;
  expect(login).toStartWith("__Host-klokkylen_login=");
  expect(start.headers.get("set-cookie")).toContain("HttpOnly; SameSite=Lax; Secure");
  const callback = "/callback?state=" + transaction.state + "&code=once";
  expect((await routes.request(callback, { headers: { cookie: login + "x" } })).headers.get("location")).toContain("hub=failed");
  expect((await routes.request("/callback?state=wrong&code=once", { headers: { cookie: login } })).headers.get("location")).toContain(
    "hub=failed",
  );
  expect(exchanges).toBe(0);
  const response = await routes.request(callback, { headers: { cookie: login } });
  expect(response.headers.get("location")).toBe("/admin/history.v2");
  expect(response.headers.getSetCookie()).toEqual(
    expect.arrayContaining([
      expect.stringContaining("__Host-klokkylen_login=; Max-Age=0"),
      expect.stringContaining("__Host-klokkylen_session=synthetic-session"),
    ]),
  );
  expect(exchanges).toBe(1);
});
