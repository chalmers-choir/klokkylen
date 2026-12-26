import { sessionToken, sessionDigest, type createAuthCookies, type LogoutEvent } from "@chalmers-choir/auth";
import { and, eq, gt, gte, inArray, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { parse } from "hono/utils/cookie";
import { accounts, hubLoginConsumptions, hubLogoutEvents, sessions } from "../db/schema";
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
  displayName: string | null;
  hubSessionId?: string;
  hubTokenIssuedAt?: Date;
  hubAccessToken: string;
  hubTokenExpiresAt: Date;
  /** Whether the UserInfo read at sign-in carried the admin claim. */
  admin: boolean;
};

/** Consume a login transaction before exchanging its code. The unique digest rejects races, even across replicas. */
export async function consumeHubLogin(db: PostgresJsDatabase, digest: string, expiresAt: number) {
  return db.transaction(async (tx) => {
    await tx.delete(hubLoginConsumptions).where(lte(hubLoginConsumptions.expiresAt, sql`statement_timestamp()`));
    const inserted = await tx
      .insert(hubLoginConsumptions)
      .values({ digest, expiresAt: new Date(expiresAt) })
      .onConflictDoNothing()
      .returning({ digest: hubLoginConsumptions.digest });
    return inserted.length === 1;
  });
}

export async function pruneExpiredAuthEvents(db: PostgresJsDatabase, through: Date | SQL = sql`statement_timestamp()`) {
  await db.delete(hubLoginConsumptions).where(lte(hubLoginConsumptions.expiresAt, through));
  await db.delete(hubLogoutEvents).where(lte(hubLogoutEvents.expiresAt, through));
}

const isToken = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

export function pruneExpiredSessions(db: PostgresJsDatabase, through: Date | SQL = sql`statement_timestamp()`) {
  return db.delete(sessions).where(lte(sessions.expiresAt, through));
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
    const hubTokenIssuedAt =
      member.issuer === localIssuer ? null : (member.hubTokenIssuedAt ?? new Date(Math.floor(signedInAt.getTime() / 1000) * 1000));
    const accountId = await db.transaction(async (tx) => {
      if (hubTokenIssuedAt) {
        // Serialize issuance and revocation for the issuer. An in-flight pre-logout exchange cannot
        // create a surviving stale session if its notification arrives while we sign in.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"klokkylen:hub-logout:" + member.issuer}, 0))`);
        const [revoked] = await tx
          .select({ jti: hubLogoutEvents.jti })
          .from(hubLogoutEvents)
          .where(
            and(
              eq(hubLogoutEvents.issuer, member.issuer),
              gte(hubLogoutEvents.issuedAt, hubTokenIssuedAt),
              gt(hubLogoutEvents.expiresAt, signedInAt),
              or(isNull(hubLogoutEvents.subject), eq(hubLogoutEvents.subject, member.subject)),
              member.hubSessionId
                ? or(isNull(hubLogoutEvents.sid), eq(hubLogoutEvents.sid, member.hubSessionId))
                : isNull(hubLogoutEvents.sid),
            ),
          )
          .limit(1);
        if (revoked) throw new Error("Hub login was revoked");
      }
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
      await tx.insert(sessions).values({
        tokenDigest,
        accountId: account!.id,
        expiresAt,
        hubSessionId: member.hubSessionId,
        hubTokenIssuedAt,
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
    const [session] = await reader
      .select({
        accountId: accounts.id,
        name: accounts.displayName,
        issuer: accounts.issuer,
        subject: accounts.subject,
        encryptedHubToken: sessions.encryptedHubToken,
        hubTokenExpiresAt: sessions.hubTokenExpiresAt,
        admin: sessions.admin,
        adminCheckedAt: sessions.adminCheckedAt,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .innerJoin(accounts, eq(accounts.id, sessions.accountId))
      .where(and(eq(sessions.tokenDigest, tokenDigest), gt(sessions.expiresAt, now())));
    if (!session || !acceptsIssuer(session.issuer)) return undefined;
    if (session.issuer === localIssuer) return { ...session, hubAccessToken: "" };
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
        .update(sessions)
        .set({ admin, adminCheckedAt: startedAt })
        .where(and(eq(sessions.tokenDigest, tokenDigest), gt(sessions.expiresAt, checkedAt), lt(sessions.adminCheckedAt, startedAt)))
        .returning({ expiresAt: sessions.expiresAt });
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
      const deleted = await db
        .delete(sessions)
        .where(eq(sessions.tokenDigest, sessionDigest(token)))
        .returning({ accountId: sessions.accountId });
      if (deleted.length) log.audit("auth.signed_out", { method: "local_logout", actorId: deleted[0]!.accountId });
    }
  }

  /** Accept only a cryptographically verified event from the configured Hub client. */
  async function revokeFromHub(event: LogoutEvent) {
    if (!acceptsIssuer(event.issuer) || event.issuer === localIssuer || (!event.subject && !event.sid))
      throw new Error("Wrong logout identity");
    return db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"klokkylen:hub-logout:" + event.issuer}, 0))`);
      const time = now();
      await tx.delete(hubLogoutEvents).where(lte(hubLogoutEvents.expiresAt, time));
      const inserted = await tx
        .insert(hubLogoutEvents)
        .values({
          issuer: event.issuer,
          jti: event.jti,
          subject: event.subject,
          sid: event.sid,
          issuedAt: new Date(event.issuedAt),
          expiresAt: new Date(time.getTime() + 24 * 60 * 60 * 1000),
        })
        .onConflictDoNothing()
        .returning({ jti: hubLogoutEvents.jti });
      if (!inserted.length) return 0;
      const accountIds = tx
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.issuer, event.issuer), event.subject ? eq(accounts.subject, event.subject) : undefined));
      const deleted = await tx
        .delete(sessions)
        .where(
          and(
            inArray(sessions.accountId, accountIds),
            event.sid ? eq(sessions.hubSessionId, event.sid) : undefined,
            lte(sessions.hubTokenIssuedAt, new Date(event.issuedAt)),
          ),
        )
        .returning({ accountId: sessions.accountId });
      return deleted.length;
    });
  }

  return { issue, issueLocal, resolveViewer, end, cookieName, revokeFromHub };
}

export type Sessions = ReturnType<typeof createSessions>;
