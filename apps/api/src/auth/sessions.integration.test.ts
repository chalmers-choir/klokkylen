import { afterAll, expect, test } from "bun:test";
import { createAuthCookies, type LogoutEvent } from "@chalmers-choir/auth";
import { drizzle } from "drizzle-orm/postgres-js";
import { testDatabase } from "../db/test-database";
import { klokkylenRolesClaim } from "./hub-roles";
import { createSessions, consumeHubLogin, pruneExpiredSessions, sessionCookie } from "./sessions";

const client = testDatabase();
afterAll(async () => client.end());

const minute = 60 * 1000;
const adminClaims = { [klokkylenRolesClaim]: ["klokkyl_admin"] };

function setup(userInfo: (accessToken: string, subject: string) => Promise<Record<string, unknown>>) {
  let now = new Date("2026-12-07T12:00:00Z");
  const calls: string[] = [];
  const sessions = createSessions(drizzle({ client: client }), {
    tokenKey: Buffer.alloc(32, 1),
    now: () => now,
    fetchUserInfo: async (accessToken, subject) => {
      calls.push(accessToken);
      return userInfo(accessToken, subject);
    },
  });
  return {
    sessions,
    calls,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    signIn: (admin: boolean, hubTokenLifetimeMs = 60 * minute) =>
      sessions.issue({
        issuer: "https://hub.test",
        subject: crypto.randomUUID(),
        displayName: "Sexmästare",
        hubAccessToken: "hub-token-" + crypto.randomUUID(),
        hubTokenExpiresAt: new Date(now.getTime() + hubTokenLifetimeMs),
        admin,
      }),
  };
}

const headers = (token: string) => new Headers({ cookie: `${sessionCookie(false)}=${token}` });

test("rechecks the admin claim at most every five minutes", async () => {
  let claims: Record<string, unknown> = adminClaims;
  const t = setup(async () => claims);
  const { token } = await t.signIn(true);

  const viewer = await t.sessions.resolveViewer(headers(token));
  expect(viewer?.name).toBe("Sexmästare");
  expect(await viewer!.adminAccess()).toBe("granted");
  expect(t.calls).toHaveLength(0);

  t.advance(5 * minute + 1);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("granted");
  expect(t.calls).toHaveLength(1);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("granted");
  expect(t.calls).toHaveLength(1);

  claims = {};
  t.advance(5 * minute + 1);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("denied");
  // Availability stays accessible.
  expect(await t.sessions.resolveViewer(headers(token))).not.toBeNull();
});

test("denies admin work when a due check fails, and retries on the next request", async () => {
  let fail = true;
  const t = setup(async () => {
    if (fail) throw new Error("Hub is down");
    return adminClaims;
  });
  const { token } = await t.signIn(true);
  t.advance(6 * minute);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("denied");
  fail = false;
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("granted");
});

test("concurrent requests share a due role check and observe the downgrade", async () => {
  const entered = Promise.withResolvers<void>();
  const claims = Promise.withResolvers<Record<string, unknown>>();
  const t = setup(() => {
    entered.resolve();
    return claims.promise;
  });
  const { token } = await t.signIn(true);
  t.advance(6 * minute);
  const [first, second] = await Promise.all([t.sessions.resolveViewer(headers(token)), t.sessions.resolveViewer(headers(token))]);

  const checks = Promise.all([first!.adminAccess(), second!.adminAccess()]);
  await entered.promise;
  claims.resolve({});
  expect(await checks).toEqual(["denied", "denied"]);
  expect(t.calls).toHaveLength(1);
});

test("a late result cannot overwrite a newer role check from another process", async () => {
  const entered = Promise.withResolvers<void>();
  const claims = Promise.withResolvers<Record<string, unknown>>();
  const earlier = setup(() => {
    entered.resolve();
    return claims.promise;
  });
  const later = setup(async () => ({}));
  const { token } = await earlier.signIn(true);
  earlier.advance(6 * minute);
  later.advance(6 * minute + 1);

  const pending = (await earlier.sessions.resolveViewer(headers(token)))!.adminAccess();
  await entered.promise;
  try {
    expect(await (await later.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("denied");
  } finally {
    claims.resolve(adminClaims);
  }
  expect(await pending).toBe("denied");
  expect(await (await later.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("denied");
});

test("sign-out during a due role check prevents the stale grant", async () => {
  const entered = Promise.withResolvers<void>();
  const claims = Promise.withResolvers<Record<string, unknown>>();
  const t = setup(() => {
    entered.resolve();
    return claims.promise;
  });
  const { token } = await t.signIn(true);
  t.advance(6 * minute);

  const pending = (await t.sessions.resolveViewer(headers(token)))!.adminAccess();
  await entered.promise;
  try {
    await t.sessions.end(headers(token));
  } finally {
    claims.resolve(adminClaims);
  }
  expect(await pending).toBe("denied");
});

test("asks for Hub renewal as soon as the Hub token expires", async () => {
  const t = setup(async () => adminClaims);
  const { token } = await t.signIn(true, 3 * minute);
  t.advance(3 * minute - 1);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("granted");
  t.advance(1);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("renewal-required");
  expect(t.calls).toHaveLength(0);
});

test("never grants admin to a member, even when the Hub check is due", async () => {
  const t = setup(async () => adminClaims);
  const { token } = await t.signIn(false);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("denied");
  t.advance(6 * minute);
  // A member granted the claim since sign-in becomes admin at the next due check.
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("granted");
});

test("ends sessions after four hours or on sign-out", async () => {
  const t = setup(async () => adminClaims);
  const first = await t.signIn(false);
  const second = await t.signIn(false);
  expect(first.expiresAt.getTime() - Date.parse("2026-12-07T12:00:00Z")).toBe(240 * minute);

  await t.sessions.end(headers(second.token));
  expect(await t.sessions.resolveViewer(headers(second.token))).toBeNull();

  t.advance(240 * minute - 1);
  expect(await t.sessions.resolveViewer(headers(first.token))).not.toBeNull();
  t.advance(1);
  expect(await t.sessions.resolveViewer(headers(first.token))).toBeNull();
  expect(await t.sessions.resolveViewer(new Headers({ cookie: `${sessionCookie(false)}=forged` }))).toBeNull();
});

test("keys accounts by issuer and subject and keeps the latest name", async () => {
  const t = setup(async () => adminClaims);
  const identity = { issuer: "https://hub.test", subject: crypto.randomUUID(), hubAccessToken: "x", admin: false };
  const hubTokenExpiresAt = new Date("2026-12-07T13:00:00Z");
  const first = await t.sessions.issue({ ...identity, displayName: "Old", hubTokenExpiresAt });
  const second = await t.sessions.issue({ ...identity, displayName: "New", hubTokenExpiresAt });
  expect(second.accountId).toBe(first.accountId);
  expect((await t.sessions.resolveViewer(headers(first.token)))?.name).toBe("New");
  const other = await t.sessions.issue({ ...identity, issuer: "https://other.test", displayName: null, hubTokenExpiresAt });
  expect(other.accountId).not.toBe(first.accountId);
});

test("pruning removes expired credentials and preserves unexpired sessions", async () => {
  const db = drizzle({ client: client });
  const now = new Date("2001-01-01T00:00:00.000Z");
  const sessions = createSessions(db, { now: () => now, fetchUserInfo: async () => ({}) });
  const expired = await sessions.issueLocal("member");
  now.setUTCHours(1);
  const active = await sessions.issueLocal("admin");
  now.setUTCHours(4);
  const result = await pruneExpiredSessions(db, now);
  expect(result.count).toBeGreaterThanOrEqual(1);
  expect(await sessions.resolveViewer(headers(expired.token))).toBeNull();
  expect(await sessions.resolveViewer(headers(active.token))).not.toBeNull();
  expect((await pruneExpiredSessions(db, now)).count).toBe(0);
  await sessions.end(headers(active.token));
});

test("rejects existing cookies after the configured Hub issuer changes", async () => {
  const original = setup(async () => adminClaims);
  const { token } = await original.signIn(true);
  const sessions = createSessions(drizzle({ client: client }), {
    now: () => new Date("2026-12-07T12:00:00Z"),
    tokenKey: Buffer.alloc(32, 1),
    acceptsIssuer: (issuer) => issuer === "https://new-issuer.test",
    fetchUserInfo: async () => adminClaims,
  });
  expect(await original.sessions.resolveViewer(headers(token))).not.toBeNull();
  expect(await sessions.resolveViewer(headers(token))).toBeNull();
});

test("stores encrypted Hub tokens and ends Hub sessions when the key rotates", async () => {
  const original = setup(async () => adminClaims);
  const { token, accountId } = await original.signIn(true);
  const local = await original.sessions.issueLocal("admin");
  const [stored] = await client`select encrypted_hub_token from klokkylen.sessions where account_id = ${accountId}`;
  expect(stored!.encrypted_hub_token).not.toContain("hub-token-");

  const rotated = createSessions(drizzle({ client: client }), {
    tokenKey: Buffer.alloc(32, 2),
    now: () => new Date("2026-12-07T12:00:00Z"),
    fetchUserInfo: async () => adminClaims,
  });
  expect(await original.sessions.resolveViewer(headers(token))).not.toBeNull();
  expect(await rotated.resolveViewer(headers(token))).toBeNull();
  expect(await rotated.resolveViewer(headers(local.token))).not.toBeNull();
});

test("one login transaction is consumed across concurrent callbacks", async () => {
  const digest = crypto.randomUUID().replaceAll("-", "");
  const db = drizzle({ client });
  const expiry = Date.now() + 60_000;
  const consumed = await Promise.all([consumeHubLogin(db, digest, expiry), consumeHubLogin(db, digest, expiry)]);
  expect(consumed.filter(Boolean)).toHaveLength(1);
  expect(await consumeHubLogin(db, digest, expiry)).toBe(false);
});

test("purpose-bound session cookies cannot be forged or replay old raw cookies; four-hour expiry remains", async () => {
  let now = Date.now();
  const cookies = createAuthCookies(
    { origin: new URL("https://app.test"), cookieSecret: "s".repeat(32), repository: "klokkylen" },
    () => now,
  );
  const sessions = createSessions(drizzle({ client }), {
    tokenKey: Buffer.alloc(32, 1),
    now: () => new Date(now),
    fetchUserInfo: async () => adminClaims,
    authCookies: cookies,
    secure: true,
  });
  const member = await sessions.issue({
    issuer: "https://hub.test",
    subject: crypto.randomUUID(),
    displayName: "Member",
    hubAccessToken: "synthetic",
    hubTokenExpiresAt: new Date(now + 10 * minute),
    admin: true,
  });
  const header = (value: string) => new Headers({ cookie: cookies.name("session") + "=" + value });
  expect(await sessions.resolveViewer(header(member.cookieValue))).not.toBeNull();
  expect(await sessions.resolveViewer(header(member.token))).toBeNull();
  expect(await sessions.resolveViewer(header(member.cookieValue + "a"))).toBeNull();
  expect(await (await sessions.resolveViewer(header(member.cookieValue)))!.adminAccess()).toBe("granted");
  now += 10 * minute;
  expect(await (await sessions.resolveViewer(header(member.cookieValue)))!.adminAccess()).toBe("renewal-required");
  now += 230 * minute;
  expect(await sessions.resolveViewer(header(member.cookieValue))).toBeNull();
});

test("logout revokes only matching previously issued sessions and replay cannot revoke a new login", async () => {
  const t = setup(async () => adminClaims);
  const issuer = "https://hub.test";
  const subject = crypto.randomUUID();
  const sid = crypto.randomUUID();
  const base = Date.parse("2026-12-07T12:00:00Z");
  const person = {
    issuer,
    subject,
    hubSessionId: sid,
    hubTokenIssuedAt: new Date(base),
    displayName: null,
    hubAccessToken: "synthetic-token",
    hubTokenExpiresAt: new Date(base + 60 * minute),
    admin: true,
  };
  const old = await t.sessions.issue(person);
  const otherSid = await t.sessions.issue({ ...person, hubSessionId: sid + "-other" });
  const otherSubject = await t.sessions.issue({ ...person, subject: subject + "-other" });
  const otherIssuer = await t.sessions.issue({ ...person, issuer: issuer + "-other" });
  const event: LogoutEvent = { issuer, subject, sid, jti: crypto.randomUUID(), issuedAt: base + 1000 };
  t.advance(2000);
  expect(await t.sessions.revokeFromHub(event)).toBe(1);
  expect(await t.sessions.resolveViewer(headers(old.token))).toBeNull();
  expect(await t.sessions.resolveViewer(headers(otherSid.token))).not.toBeNull();
  expect(await t.sessions.resolveViewer(headers(otherSubject.token))).not.toBeNull();
  expect(await t.sessions.resolveViewer(headers(otherIssuer.token))).not.toBeNull();
  await expect(t.sessions.issue(person)).rejects.toThrow("revoked");
  const newSession = await t.sessions.issue({ ...person, hubTokenIssuedAt: new Date(base + 2000) });
  expect(await t.sessions.revokeFromHub(event)).toBe(0);
  expect(await t.sessions.resolveViewer(headers(newSession.token))).not.toBeNull();
  // A subject-only logout ends all of that person's sessions, regardless of sid.
  expect(await t.sessions.revokeFromHub({ issuer, subject, jti: crypto.randomUUID(), issuedAt: base + 3000 })).toBe(2);
  expect(await t.sessions.resolveViewer(headers(newSession.token))).toBeNull();
  expect(await t.sessions.resolveViewer(headers(otherSid.token))).toBeNull();
  expect(await t.sessions.resolveViewer(headers(otherSubject.token))).not.toBeNull();
});
