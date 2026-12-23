import { expect, test } from "bun:test";
import { createAccess, localSignInEnabled } from ".";
import { createApp } from "../app";
import { localPath } from "./routes";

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
  const app = createApp(undefined, createAccess(undefined, {}));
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
