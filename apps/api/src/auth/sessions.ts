import { sessionToken, sessionDigest, type createAuthCookies } from "@chalmers-choir/auth";
import { authSessions, postgresSessions } from "@chalmers-choir/auth/db";
import { and, eq, exists, gt, lt } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { parse } from "hono/utils/cookie";
import { accounts, sessionDetails } from "../db/schema";
import { log } from "../log";
import { hasKlokkylAdminRole } from "./hub-roles";
import { openHubToken, sealHubToken } from "./hub-token";
import type { AdminAccess, Viewer } from "./viewer";

export const sessionLifetimeMs = 4 * 60 * 60 * 1000;
const adminCheckIntervalMs = 5 * 60 * 1000;

/** Accounts for local development sign-in. Their role is fixed, so no Hub check applies. */
export const localIssuer = "klokkylen:local-development";
const localNames = { admin: "Lokal admin", member: "Lokal medlem" } as const;

export const sessionCookie = (secure: boolean) => (secure ? "__Host-klokkylen_session" : "klokkylen_session");

export type FetchUserInfo = (accessToken: string, subject: string) => Promise<Record<string, unknown>>;

export type SignedInMember = {
  issuer: string;
  subject: string;
  sid?: string;
  displayName: string | null;
  hubAccessToken: string;
  hubTokenExpiresAt: Date;
  /** Whether the UserInfo read at sign-in carried the admin claim. */
  admin: boolean;
};

const isToken = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

// The application-specific data is relational and cascades with the shared session.
function isSessionData(value: unknown): value is Record<string, never> {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0;
}

export function sessionStore(db: PostgresJsDatabase, now = Date.now) {
  return postgresSessions(db, isSessionData, now);
}

export function pruneExpiredSessions(db: PostgresJsDatabase, through = new Date()) {
  return sessionStore(db, () => through.getTime()).cleanup();
}

export function createSessions(
  db: PostgresJsDatabase,
  {
    fetchUserInfo,
    tokenKey,
    now = () => new Date(),
    secure = false,
    authCookies,
    acceptsIssuer = () => true,
  }: {
    fetchUserInfo: FetchUserInfo;
    tokenKey?: Buffer;
    now?: () => Date;
    secure?: boolean;
    authCookies?: ReturnType<typeof createAuthCookies>;
    acceptsIssuer?: (issuer: string) => boolean;
  },
) {
  const cookieName = authCookies?.name("session") ?? sessionCookie(secure);
  const roleChecks = new Map<string, Promise<AdminAccess>>();
  const store = sessionStore(db, () => now().getTime());
  const presentedToken = (headers: Headers) => {
    if (authCookies) {
      const value = authCookies.read("session", headers.get("cookie"));
      return authCookies.open("session", value, isToken)?.data ?? null;
    }
    const token = parse(headers.get("cookie") ?? "", cookieName)[cookieName];
    return isToken(token) ? token : null;
  };

  async function issue(member: SignedInMember) {
    const signedInAt = now();
    const token = sessionToken();
    const tokenDigest = sessionDigest(token);
    let encryptedHubToken: string | null = null;
    if (member.issuer !== localIssuer) {
      if (!tokenKey || !member.hubAccessToken) throw new Error("A Hub session requires a token and encryption key");
      encryptedHubToken = sealHubToken(tokenKey, member.hubAccessToken, tokenDigest);
    }
    const expiresAt = new Date(signedInAt.getTime() + sessionLifetimeMs);
    const accountId = await db.transaction(async (tx) => {
      const [account] = await tx
        .insert(accounts)
        .values({
          issuer: member.issuer,
          subject: member.subject,
          displayName: member.displayName,
          hasAdminHistory: member.admin,
        })
        .onConflictDoUpdate({
          target: [accounts.issuer, accounts.subject],
          set: { displayName: member.displayName, ...(member.admin && { hasAdminHistory: true }) },
        })
        .returning({ id: accounts.id });
      await pruneExpiredSessions(tx, signedInAt);
      await sessionStore(tx, () => now().getTime()).insert(tokenDigest, {
        data: {},
        ...(member.issuer === localIssuer
          ? {}
          : {
              identity: { issuer: member.issuer, subject: member.subject, ...(member.sid ? { sid: member.sid } : {}) },
            }),
        issuedAt: signedInAt.getTime(),
        expiresAt: expiresAt.getTime(),
      });
      await tx.insert(sessionDetails).values({
        tokenDigest,
        accountId: account!.id,
        encryptedHubToken,
        hubTokenExpiresAt: member.hubTokenExpiresAt,
        admin: member.admin,
        adminCheckedAt: signedInAt,
      });
      return account!.id;
    });
    return { token, cookieValue: authCookies ? authCookies.seal("session", token, signedInAt.getTime()) : token, expiresAt, accountId };
  }

  async function findSession(tokenDigest: string, reader = db) {
    const shared = await (reader === db ? store : sessionStore(reader, () => now().getTime())).find(tokenDigest);
    if (!shared) return undefined;
    const [details] = await reader
      .select({
        accountId: accounts.id,
        name: accounts.displayName,
        issuer: accounts.issuer,
        subject: accounts.subject,
        encryptedHubToken: sessionDetails.encryptedHubToken,
        hubTokenExpiresAt: sessionDetails.hubTokenExpiresAt,
        admin: sessionDetails.admin,
        adminCheckedAt: sessionDetails.adminCheckedAt,
      })
      .from(sessionDetails)
      .innerJoin(accounts, eq(accounts.id, sessionDetails.accountId))
      .where(eq(sessionDetails.tokenDigest, tokenDigest));
    if (!details || !acceptsIssuer(details.issuer)) return undefined;
    const session = { ...details, expiresAt: new Date(shared.expiresAt) };
    if (session.expiresAt <= now()) return undefined;
    if (session.issuer === localIssuer) return shared.identity ? undefined : { ...session, hubAccessToken: "" };
    if (shared.identity?.issuer !== session.issuer || shared.identity?.subject !== session.subject) return undefined;
    const hubAccessToken = tokenKey && session.encryptedHubToken && openHubToken(tokenKey, session.encryptedHubToken, tokenDigest);
    if (!hubAccessToken) return undefined;
    return { ...session, hubAccessToken };
  }

  function cachedRole(session: Awaited<ReturnType<typeof findSession>> | undefined, at: Date): AdminAccess | undefined {
    if (!session || session.expiresAt <= at) return "denied";
    if (session.issuer === localIssuer) return session.admin ? "granted" : "denied";
    if (session.hubTokenExpiresAt <= at) return session.admin ? "renewal-required" : "denied";
    if (at.getTime() - session.adminCheckedAt.getTime() <= adminCheckIntervalMs) {
      return session.admin ? "granted" : "denied";
    }
  }

  async function recheckRole(tokenDigest: string): Promise<AdminAccess> {
    const session = await findSession(tokenDigest);
    if (!session) return "denied";
    const startedAt = now();
    const cached = cachedRole(session, startedAt);
    if (cached) return cached;

    let admin: boolean;
    try {
      admin = hasKlokkylAdminRole(await fetchUserInfo(session.hubAccessToken, session.subject));
      log.debug("auth.role_checked", { actorId: session.accountId, admin });
    } catch {
      // A failed check denies admin work now and is retried on the next admin request.
      log.warn("auth.role_check_failed", { reason: "userinfo_unavailable" });
      return "denied";
    }

    return db.transaction(async (tx) => {
      // Sign-in also writes the account before its sessions.
      if (admin) {
        await tx
          .update(accounts)
          .set({ hasAdminHistory: true })
          .where(and(eq(accounts.id, session.accountId), eq(accounts.hasAdminHistory, false)));
      }
      const checkedAt = now();
      // Another process may have completed a newer check or ended this session during UserInfo.
      const [saved] = await tx
        .update(sessionDetails)
        .set({ admin, adminCheckedAt: startedAt })
        .where(
          and(
            eq(sessionDetails.tokenDigest, tokenDigest),
            lt(sessionDetails.adminCheckedAt, startedAt),
            exists(
              tx
                .select({ digest: authSessions.tokenDigest })
                .from(authSessions)
                .where(and(eq(authSessions.tokenDigest, tokenDigest), gt(authSessions.expiresAt, checkedAt))),
            ),
          ),
        )
        .returning({ digest: sessionDetails.tokenDigest });
      if (!saved) return cachedRole(await findSession(tokenDigest, tx), now()) ?? "denied";
      return cachedRole({ ...session, admin, adminCheckedAt: startedAt }, now()) ?? "denied";
    });
  }

  async function resolveViewer(headers: Headers): Promise<Viewer | null> {
    const token = presentedToken(headers);
    if (!token) return null;
    const tokenDigest = sessionDigest(token);
    const session = await findSession(tokenDigest);
    if (!session) return null;

    async function adminAccess(): Promise<AdminAccess> {
      const cached = cachedRole(session, now());
      if (cached) return cached;
      let check = roleChecks.get(tokenDigest);
      if (!check) {
        check = recheckRole(tokenDigest).finally(() => roleChecks.delete(tokenDigest));
        roleChecks.set(tokenDigest, check);
      }
      return check;
    }

    return { accountId: session.accountId, name: session.name, adminAccess };
  }

  /** Signs in as a seeded local identity. Only offered in local development. */
  function issueLocal(role: "admin" | "member") {
    return issue({
      issuer: localIssuer,
      subject: role,
      displayName: localNames[role],
      hubAccessToken: "",
      hubTokenExpiresAt: new Date(0),
      admin: role === "admin",
    });
  }

  async function end(headers: Headers) {
    const token = presentedToken(headers);
    if (token) {
      const digest = sessionDigest(token);
      const accountId = await db.transaction(async (tx) => {
        const [row] = await tx
          .select({ accountId: sessionDetails.accountId })
          .from(authSessions)
          .innerJoin(sessionDetails, eq(authSessions.tokenDigest, sessionDetails.tokenDigest))
          .where(eq(authSessions.tokenDigest, digest))
          .for("update", { of: authSessions });
        if (row) await sessionStore(tx).delete(digest);
        return row?.accountId;
      });
      if (accountId) log.audit("auth.signed_out", { method: "local_logout", actorId: accountId });
    }
  }

  return { issue, issueLocal, resolveViewer, end, cookieName };
}

export type Sessions = ReturnType<typeof createSessions>;
