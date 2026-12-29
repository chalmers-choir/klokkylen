import { sessionToken, sessionDigest, type createAuthCookies } from "@chalmers-choir/auth";
import { authSessions, postgresSessions } from "@chalmers-choir/auth/db";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { parse } from "hono/utils/cookie";
import * as z from "zod";
import { accounts } from "../db/schema";
import { log } from "../log";
import type { Viewer } from "./viewer";

export const sessionLifetimeMs = 4 * 60 * 60 * 1000;

/** Accounts for local development sign-in. */
export const localIssuer = "klokkylen:local-development";
const localNames = { admin: "Lokal admin", member: "Lokal medlem" } as const;

export const sessionCookie = (secure: boolean) => (secure ? "__Host-klokkylen_session" : "klokkylen_session");

export type SignedInMember = {
  issuer: string;
  subject: string;
  sid?: string;
  displayName: string | null;
  /** The admin claim verified at sign-in. Fixed for this session. */
  admin: boolean;
};

const isToken = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

const sessionData = z.strictObject({ accountId: z.uuid(), admin: z.boolean() });
function isSessionData(value: unknown): value is z.infer<typeof sessionData> {
  return sessionData.safeParse(value).success;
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
    now = () => new Date(),
    secure = false,
    authCookies,
    acceptsIssuer = () => true,
  }: {
    now?: () => Date;
    secure?: boolean;
    authCookies?: ReturnType<typeof createAuthCookies>;
    acceptsIssuer?: (issuer: string) => boolean;
  } = {},
) {
  const cookieName = authCookies?.name("session") ?? sessionCookie(secure);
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
      await sessionStore(tx, () => now().getTime()).insert(sessionDigest(token), {
        data: { accountId: account!.id, admin: member.admin },
        ...(member.issuer === localIssuer
          ? {}
          : { identity: { issuer: member.issuer, subject: member.subject, ...(member.sid ? { sid: member.sid } : {}) } }),
        issuedAt: signedInAt.getTime(),
        expiresAt: expiresAt.getTime(),
      });
      return account!.id;
    });
    return { token, cookieValue: authCookies ? authCookies.seal("session", token, signedInAt.getTime()) : token, expiresAt, accountId };
  }

  async function resolveViewer(headers: Headers): Promise<Viewer | null> {
    const token = presentedToken(headers);
    if (!token) return null;
    const session = await store.find(sessionDigest(token));
    if (!session || session.expiresAt > session.issuedAt + sessionLifetimeMs) return null;
    const [account] = await db
      .select({ id: accounts.id, name: accounts.displayName, issuer: accounts.issuer, subject: accounts.subject })
      .from(accounts)
      .where(eq(accounts.id, session.data.accountId));
    if (!account || !acceptsIssuer(account.issuer) || session.expiresAt <= now().getTime()) return null;
    if (account.issuer === localIssuer) {
      if (session.identity) return null;
    } else if (session.identity?.issuer !== account.issuer || session.identity?.subject !== account.subject) {
      return null;
    }
    return { accountId: account.id, name: account.name, admin: session.data.admin };
  }

  /** Signs in as a seeded local identity. Only offered in local development. */
  function issueLocal(role: "admin" | "member") {
    return issue({ issuer: localIssuer, subject: role, displayName: localNames[role], admin: role === "admin" });
  }

  async function end(headers: Headers) {
    const token = presentedToken(headers);
    if (token) {
      const digest = sessionDigest(token);
      const accountId = await db.transaction(async (tx) => {
        const [row] = await tx
          .select({ data: authSessions.data })
          .from(authSessions)
          .where(eq(authSessions.tokenDigest, digest))
          .for("update");
        if (row) await sessionStore(tx).delete(digest);
        return isSessionData(row?.data) ? row.data.accountId : undefined;
      });
      if (accountId) log.audit("auth.signed_out", { method: "local_logout", actorId: accountId });
    }
  }

  return { issue, issueLocal, resolveViewer, end, cookieName };
}

export type Sessions = ReturnType<typeof createSessions>;
