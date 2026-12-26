import { isLoginTransaction, type LoginTransaction } from "@chalmers-choir/auth";
import { parseInput } from "@klokkylen/contracts/http-values";
import { sessionSchema, signInMethodsSchema, signInRoleSchema } from "@klokkylen/contracts/public-wire";
import { Hono, type Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import * as z from "zod";
import { log } from "../log";
import { operation as describe } from "../openapi";
import { LogoutVerificationUnavailable, type HubSignIn } from "./hub";
import type { Sessions } from "./sessions";
import { signInRequired } from "./viewer";

type Login = { transaction: LoginTransaction; returnTo: string };
function isLogin(value: unknown): value is Login {
  if (!value || typeof value !== "object") return false;
  const login = value as Partial<Login>;
  return isLoginTransaction(login.transaction) && typeof login.returnTo === "string" && localPath(login.returnTo) === login.returnTo;
}
const logoutSchema = z.object({ logout_token: z.string().min(1).max(16384) });

/** A same-origin path to return to after sign-in. Anything else returns to the fridge. */
export function localPath(value: string | undefined) {
  // Browsers drop tabs and newlines from a Location header, so `/\t/evil.test` would become `//evil.test`.
  // oxlint-disable-next-line no-control-regex -- control characters are exactly what this refuses.
  return value && /^\/(?![/\\])[^\0-\x1f\x7f\\]*$/.test(value) ? value : "/";
}

function hubFailed(c: Context, returnTo = "/") {
  const search = new URLSearchParams({ hub: "failed" });
  if (returnTo !== "/") search.set("returnTo", returnTo);
  return c.redirect(`/?${search}`, 303);
}

function preventCaching(c: Context) {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
}

export type AuthRouteOptions = {
  sessions: Sessions | undefined;
  hub: HubSignIn | undefined;
  /** Offers `POST /dev/sign-in` for the seeded local identities. */
  localSignIn: boolean;
};

const signInQuerySchema = z.object({ returnTo: z.string().optional() });

export function authRoutes({ sessions, hub, localSignIn }: AuthRouteOptions) {
  const secure = hub?.secure ?? false;
  const cookie = { path: "/", httpOnly: true, sameSite: "Lax", secure } as const;
  const routes = new Hono();
  routes.use("*", async (c, next) => {
    preventCaching(c);
    await next();
  });

  function startSession(c: Context, session: { cookieValue: string; expiresAt: Date }) {
    setCookie(c, sessions!.cookieName, session.cookieValue, {
      ...cookie,
      maxAge: Math.floor((session.expiresAt.getTime() - Date.now()) / 1000),
    });
  }

  routes.get("/methods", describe({ id: "getSignInMethods", summary: "Available ways to sign in", response: signInMethodsSchema }), (c) =>
    c.json({ hub: Boolean(hub && sessions), local: Boolean(localSignIn && sessions) }),
  );

  routes.get("/session", describe({ id: "getSession", summary: "The signed-in member", response: sessionSchema }), async (c) => {
    const viewer = await sessions?.resolveViewer(c.req.raw.headers);
    if (!viewer) return c.json(signInRequired, 401);
    const access = await viewer.adminAccess();
    if (access === "renewal-required") log.info("auth.renewal_required", { actorId: viewer.accountId });
    return c.json({
      accountId: viewer.accountId,
      name: viewer.name,
      admin: access === "granted",
      renewalRequired: access === "renewal-required",
    });
  });

  routes.post("/sign-out", describe({ id: "signOut", summary: "End the session", status: 204 }), async (c) => {
    if (sessions) {
      await sessions.end(c.req.raw.headers);
      deleteCookie(c, sessions.cookieName, cookie);
    }
    return c.body(null, 204);
  });

  if (localSignIn && sessions) {
    routes.post(
      "/dev/sign-in",
      describe({
        id: "signInLocally",
        summary: "Sign in as a local development member",
        body: signInRoleSchema,
        response: signInRoleSchema,
      }),
      async (c) => {
        if (c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
          return c.json({ error: "Ange rollen i ett JSON-objekt." }, 400);
        }
        const parsed = parseInput(signInRoleSchema, await c.req.json<unknown>().catch(() => undefined));
        if ("error" in parsed) return c.json({ error: parsed.error }, 400);
        const { role } = parsed.value;
        startSession(c, await sessions.issueLocal(role));
        return c.json({ role }, 200);
      },
    );
  }

  if (!hub || !sessions) {
    routes.get("/sign-in", (c) => c.json({ error: "CSK Hub sign-in is not configured." }, 503));
    return routes;
  }

  routes.get(
    "/sign-in",
    describe({ id: "startHubSignIn", summary: "Redirect to CSK Hub", query: signInQuerySchema, status: 303 }),
    async (c) => {
      const query = parseInput(signInQuerySchema, c.req.query());
      if ("error" in query) return c.json({ error: query.error }, 400);
      const returnTo = localPath(query.value.returnTo);
      try {
        const { authorization, transaction } = await hub.begin();
        const value = hub.cookies.seal("login", { transaction, returnTo }, transaction.startedAt);
        c.header("Set-Cookie", hub.cookies.set("login", value, transaction.startedAt), { append: true });
        return c.redirect(authorization.href, 303);
      } catch {
        log.error("auth.sign_in_failed", { method: "hub", reason: "start_failed" });
        return hubFailed(c, returnTo);
      }
    },
  );

  routes.get(
    "/callback",
    describe({ id: "finishHubSignIn", summary: "Return from CSK Hub and start a session", status: 303 }),
    async (c) => {
      const signed = hub.cookies.read("login", c.req.header("cookie"));
      c.header("Set-Cookie", hub.cookies.clear("login"), { append: true });
      const login = hub.cookies.open("login", signed, isLogin);
      if (!login) {
        log.warn("auth.sign_in_failed", { method: "hub", reason: "expired" });
        return hubFailed(c);
      }

      const { transaction, returnTo } = login.data;
      const { state } = transaction;
      const query = z.object({ state: z.string(), code: z.string().min(1), error: z.never().optional() }).safeParse(c.req.query());
      if (!query.success || query.data.state !== state) {
        const hubError = c.req.query("state") === state ? c.req.query("error") : undefined;
        log.warn("auth.sign_in_failed", {
          method: "hub",
          reason: hubError ? "refused_by_hub" : "state_mismatch",
        });
        return hubFailed(c, returnTo);
      }

      try {
        const member = await hub.finish(new URL(c.req.url).search, transaction);
        // Renewal replaces the session it renews.
        await sessions.end(c.req.raw.headers);
        const session = await sessions.issue(member);
        startSession(c, session);
        log.audit("auth.signed_in", { method: "hub", actorId: session.accountId, admin: member.admin });
        return c.redirect(returnTo, 303);
      } catch {
        log.error("auth.sign_in_failed", { method: "hub", reason: "exchange_failed" });
        return hubFailed(c, returnTo);
      }
    },
  );

  // Server-to-server OIDC back-channel logout. Session cookies provide no authority here.
  routes.post(
    "/backchannel-logout",
    describe({
      id: "hubBackchannelLogout",
      summary: "End sessions named by a verified Hub logout token",
      body: logoutSchema,
      bodyContentType: "application/x-www-form-urlencoded",
      status: 200,
    }),
    async (c) => {
      if (c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/x-www-form-urlencoded")
        return c.json({ error: "Invalid logout token" }, 400);
      const text = await c.req.text();
      const form = new URLSearchParams(text);
      const parsed = logoutSchema.safeParse(Object.fromEntries(form));
      if (text.length > 32768 || form.getAll("logout_token").length !== 1 || !parsed.success)
        return c.json({ error: "Invalid logout token" }, 400);
      let event;
      try {
        event = await hub.verifyLogout(parsed.data.logout_token);
      } catch (error) {
        if (error instanceof LogoutVerificationUnavailable) {
          log.warn("auth.logout_rejected", { method: "hub", reason: "verification_unavailable" });
          return c.json({ error: "Logout verification unavailable" }, 503);
        }
        log.warn("auth.logout_rejected", { method: "hub", reason: "invalid_token" });
        return c.json({ error: "Invalid logout token" }, 400);
      }
      const ended = await sessions.revokeFromHub(event);
      log.audit("auth.signed_out", { method: "hub_backchannel", sessions: ended });
      return c.body(null, 200);
    },
  );

  return routes;
}
