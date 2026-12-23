import { parseInput } from "@klokkylen/contracts/http-values";
import { sessionSchema, signInMethodsSchema, signInRoleSchema } from "@klokkylen/contracts/public-wire";
import { Hono, type Context } from "hono";
import { deleteCookie, getSignedCookie, setCookie, setSignedCookie } from "hono/cookie";
import * as z from "zod";
import { log } from "../log";
import { operation as describe } from "../openapi";
import type { HubSignIn } from "./hub";
import type { Sessions } from "./sessions";
import { signInRequired } from "./viewer";

const transactionAgeSeconds = 600;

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
  const transactionCookie = secure ? "__Host-klokkylen_hub" : "klokkylen_hub";
  const cookie = { path: "/", httpOnly: true, sameSite: "Lax", secure } as const;
  const routes = new Hono();
  routes.use("*", async (c, next) => {
    preventCaching(c);
    await next();
  });

  function startSession(c: Context, session: { token: string; expiresAt: Date }) {
    setCookie(c, sessions!.cookieName, session.token, {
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
        const expires = Date.now() + transactionAgeSeconds * 1000;
        await setSignedCookie(
          c,
          transactionCookie,
          [transaction.verifier, transaction.state, transaction.nonce, expires, encodeURIComponent(returnTo)].join("."),
          hub.cookieSecret,
          { ...cookie, maxAge: transactionAgeSeconds },
        );
        return c.redirect(authorization.href, 303);
      } catch (error) {
        log.error("auth.sign_in_failed", { method: "hub", reason: "start_failed", err: error });
        return hubFailed(c, returnTo);
      }
    },
  );

  routes.get(
    "/callback",
    describe({ id: "finishHubSignIn", summary: "Return from CSK Hub and start a session", status: 303 }),
    async (c) => {
      const signed = await getSignedCookie(c, hub.cookieSecret, transactionCookie);
      deleteCookie(c, transactionCookie, cookie);
      // The PKCE values are base64url, so only the trailing return path can contain dots.
      const [verifier, state, nonce, expires, ...returnPath] = signed ? signed.split(".") : [];
      if (!verifier || !state || !nonce || !(Number(expires) > Date.now())) {
        log.warn("auth.sign_in_failed", { method: "hub", reason: "expired" });
        return hubFailed(c);
      }

      const returnTo = localPath(decodeURIComponent(returnPath.join(".")));
      const query = z.object({ state: z.string(), code: z.string().min(1), error: z.never().optional() }).safeParse(c.req.query());
      if (!query.success || query.data.state !== state) {
        const hubError = c.req.query("state") === state ? c.req.query("error") : undefined;
        log.warn("auth.sign_in_failed", {
          method: "hub",
          reason: hubError ? "refused_by_hub" : "state_mismatch",
          hubError: hubError?.slice(0, 50),
        });
        return hubFailed(c, returnTo);
      }

      try {
        const member = await hub.finish(new URL(c.req.url).search, { verifier, state, nonce });
        // Renewal replaces the session it renews.
        await sessions.end(c.req.raw.headers);
        const session = await sessions.issue(member);
        startSession(c, session);
        log.audit("auth.signed_in", { method: "hub", actorId: session.accountId, admin: member.admin });
        return c.redirect(returnTo, 303);
      } catch (error) {
        log.error("auth.sign_in_failed", { method: "hub", reason: "exchange_failed", err: error });
        return hubFailed(c, returnTo);
      }
    },
  );

  return routes;
}
