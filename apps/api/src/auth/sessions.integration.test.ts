import { afterAll, expect, test } from "bun:test";
import { createAuthCookies, sessionDigest } from "@chalmers-choir/auth";
import { drizzle } from "drizzle-orm/postgres-js";
import { testDatabase } from "../db/test-database";
import { createSessions, pruneExpiredSessions, sessionCookie, sessionLifetimeMs, sessionStore, type SignedInMember } from "./sessions";

const client = testDatabase();
afterAll(async () => client.end());

const minute = 60 * 1000;
const start = new Date("2026-12-07T12:00:00Z");
const headers = (token: string) => new Headers({ cookie: `${sessionCookie(false)}=${token}` });

function member(admin = false): SignedInMember {
  return {
    issuer: "https://hub.test",
    subject: crypto.randomUUID(),
    sid: crypto.randomUUID(),
    displayName: "Sexmästare",
    admin,
  };
}

function setup() {
  let now = new Date(start);
  const sessions = createSessions(drizzle({ client }), { now: () => now });
  return {
    sessions,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

test("the verified admin claim is a snapshot until expiry, not a live Hub permission check", async () => {
  const t = setup();
  const identity = member(true);
  const original = await t.sessions.issue(identity);
  expect((await t.sessions.resolveViewer(headers(original.token)))?.admin).toBe(true);

  t.advance(180 * minute);
  // A new sign-in in another browser reflects the changed claim. It doesn't mutate the old session.
  const downgraded = await t.sessions.issue({ ...identity, admin: false });
  expect(downgraded.accountId).toBe(original.accountId);
  expect((await t.sessions.resolveViewer(headers(downgraded.token)))?.admin).toBe(false);
  expect((await t.sessions.resolveViewer(headers(original.token)))?.admin).toBe(true);

  t.advance(60 * minute);
  expect(await t.sessions.resolveViewer(headers(original.token))).toBeNull();
  expect((await t.sessions.resolveViewer(headers(downgraded.token)))?.admin).toBe(false);
  const promoted = await t.sessions.issue(identity);
  expect((await t.sessions.resolveViewer(headers(promoted.token)))?.admin).toBe(true);
  expect((await t.sessions.resolveViewer(headers(downgraded.token)))?.admin).toBe(false);

  const [account] = await client`select has_admin_history from klokkylen.accounts where id = ${original.accountId}`;
  expect(account?.has_admin_history).toBe(true);
});

test("ends sessions after four hours or on sign-out", async () => {
  const t = setup();
  const first = await t.sessions.issue(member());
  const second = await t.sessions.issue(member());
  expect(first.expiresAt.getTime() - start.getTime()).toBe(sessionLifetimeMs);

  await t.sessions.end(headers(second.token));
  expect(await t.sessions.resolveViewer(headers(second.token))).toBeNull();

  t.advance(240 * minute - 1);
  expect(await t.sessions.resolveViewer(headers(first.token))).not.toBeNull();
  t.advance(1);
  expect(await t.sessions.resolveViewer(headers(first.token))).toBeNull();
  expect(await t.sessions.resolveViewer(new Headers({ cookie: `${sessionCookie(false)}=forged` }))).toBeNull();
});

test("keys accounts by issuer and subject and keeps the latest name", async () => {
  const t = setup();
  const identity = member();
  const first = await t.sessions.issue({ ...identity, displayName: "Old" });
  const second = await t.sessions.issue({ ...identity, displayName: "New" });
  expect(second.accountId).toBe(first.accountId);
  expect((await t.sessions.resolveViewer(headers(first.token)))?.name).toBe("New");
  const other = await t.sessions.issue({ ...identity, issuer: "https://other.test", displayName: null });
  expect(other.accountId).not.toBe(first.accountId);
});

test("new sign-ins do not prune expired credentials; cleanup removes only expired sessions", async () => {
  const db = drizzle({ client });
  const now = new Date("2001-01-01T00:00:00.000Z");
  const sessions = createSessions(db, { now: () => now });
  const expired = await sessions.issueLocal("member");
  now.setUTCHours(4);
  const active = await sessions.issueLocal("admin");
  expect(await sessions.resolveViewer(headers(expired.token))).toBeNull();
  expect(await client`select token_digest from auth_session where token_digest = ${sessionDigest(expired.token)}`).toHaveLength(1);
  const result = await pruneExpiredSessions(db, now);
  expect(result.sessions).toBeGreaterThanOrEqual(1);
  expect(await sessions.resolveViewer(headers(expired.token))).toBeNull();
  expect(await sessions.resolveViewer(headers(active.token))).not.toBeNull();
  expect((await pruneExpiredSessions(db, now)).sessions).toBe(0);
  await sessions.end(headers(active.token));
});

test("rejects existing cookies after the configured Hub issuer changes or local sign-in is disabled", async () => {
  const original = setup();
  const { token } = await original.sessions.issue(member(true));
  const local = await original.sessions.issueLocal("admin");
  const sessions = createSessions(drizzle({ client }), {
    now: () => new Date(start),
    acceptsIssuer: (issuer) => issuer === "https://new-issuer.test",
  });
  expect(await original.sessions.resolveViewer(headers(token))).not.toBeNull();
  expect(await original.sessions.resolveViewer(headers(local.token))).not.toBeNull();
  expect(await sessions.resolveViewer(headers(token))).toBeNull();
  expect(await sessions.resolveViewer(headers(local.token))).toBeNull();
});

test("shared rows contain verified Hub identity and a validated account/admin snapshot, never tokens", async () => {
  const t = setup();
  const input = member(true);
  const signedIn = await t.sessions.issue(input);
  const local = await t.sessions.issueLocal("member");
  const [hub] = await client`select issuer, subject, sid, data from auth_session where token_digest = ${sessionDigest(signedIn.token)}`;
  expect(hub).toEqual({
    issuer: input.issuer,
    subject: input.subject,
    sid: input.sid,
    data: { accountId: signedIn.accountId, admin: true },
  });
  const [localRow] = await client`select issuer, subject, sid, data from auth_session where token_digest = ${sessionDigest(local.token)}`;
  expect(localRow).toEqual({ issuer: null, subject: null, sid: null, data: { accountId: local.accountId, admin: false } });
  await t.sessions.end(headers(signedIn.token));
  expect(await client`select token_digest from auth_session where token_digest = ${sessionDigest(signedIn.token)}`).toHaveLength(0);
  expect(await client`select id from klokkylen.accounts where id = ${signedIn.accountId}`).toHaveLength(1);
});

test("rejects invalid session payloads and an account not matching the Hub identity", async () => {
  const t = setup();
  const first = await t.sessions.issue(member(false));
  const second = await t.sessions.issue(member(true));
  const digest = sessionDigest(first.token);
  await client`update auth_session set data = ${client.json({ accountId: first.accountId, admin: "yes" })} where token_digest = ${digest}`;
  expect(await t.sessions.resolveViewer(headers(first.token))).toBeNull();
  await client`update auth_session set data = ${client.json({ accountId: second.accountId, admin: true })} where token_digest = ${digest}`;
  expect(await t.sessions.resolveViewer(headers(first.token))).toBeNull();
});

test("consumes login state once across processes and cleans the expired marker", async () => {
  const db = drizzle({ client });
  const at = Date.now();
  const first = sessionStore(db, () => at);
  const second = sessionStore(db, () => at);
  const digest = sessionDigest(crypto.randomUUID());
  expect((await Promise.all([first.consumeLogin(digest, at + minute), second.consumeLogin(digest, at + minute)])).sort()).toEqual([
    false,
    true,
  ]);
  expect(await first.consumeLogin(digest, at + minute)).toBe(false);
  expect(await sessionStore(db, () => at + minute).cleanup()).toMatchObject({ logins: expect.any(Number) });
  expect(await client`select digest from auth_login where digest = ${digest}`).toHaveLength(0);
});

test("purpose-bound session cookies cannot be forged or replay old raw cookies; four-hour expiry remains", async () => {
  let now = Date.now();
  const cookies = createAuthCookies(
    { origin: new URL("https://app.test"), cookieSecret: "s".repeat(32), repository: "klokkylen", sessionLifetimeMs },
    () => now,
  );
  const sessions = createSessions(drizzle({ client }), {
    now: () => new Date(now),
    authCookies: cookies,
    secure: true,
  });
  const signedIn = await sessions.issue(member(true));
  const header = (value: string) => new Headers({ cookie: cookies.name("session") + "=" + value });
  expect((await sessions.resolveViewer(header(signedIn.cookieValue)))?.admin).toBe(true);
  expect(await sessions.resolveViewer(header(signedIn.token))).toBeNull();
  expect(await sessions.resolveViewer(header(signedIn.cookieValue + "a"))).toBeNull();
  now += 239 * minute;
  expect((await sessions.resolveViewer(header(signedIn.cookieValue)))?.admin).toBe(true);
  now += minute;
  expect(await sessions.resolveViewer(header(signedIn.cookieValue))).toBeNull();
});
