import { createHash } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";

/** The largest request body the API reads. Receipts and counts are well under this. */
export const maxRequestBytes = 1024 * 1024;

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Refuses state-changing requests that a browser marks as coming from another site or origin. Session cookies are
 * SameSite=Lax, which still lets sibling subdomains on the same site send them, and handlers read JSON bodies whatever
 * the Content-Type, so a plain form post could otherwise reach them. Requests without Sec-Fetch-Site or Origin, such as
 * scripts and tests, are not browser cross-site requests and pass.
 */
export function rejectCrossSiteWrites(trustedOrigins: readonly string[] = []): MiddlewareHandler {
  return async (c, next) => {
    if (safeMethods.has(c.req.method)) return next();
    const site = c.req.header("Sec-Fetch-Site");
    const origin = c.req.header("Origin");
    const crossSite =
      site !== undefined
        ? site !== "same-origin" && site !== "none"
        : // A proxy may rewrite Host, so the configured public origin also counts as this origin.
          origin !== undefined && origin !== new URL(c.req.url).origin && !trustedOrigins.includes(origin);
    if (crossSite) return c.json({ code: "CROSS_SITE_REQUEST", error: "The request must come from Klokkylen." }, 403);
    return next();
  };
}

/** Caps request bodies so a signed-in client cannot make the API buffer arbitrary amounts of data. */
export function limitRequestBodies(): MiddlewareHandler {
  const limit = (maxSize: number) =>
    bodyLimit({
      maxSize,
      onError: (c) => c.json({ code: "PAYLOAD_TOO_LARGE", error: "The request is too large." }, 413),
    });
  const general = limit(maxRequestBytes);
  // Allow 334 kB for a base64 photo plus the catalogue fields and JSON overhead.
  const product = limit(512 * 1024);
  const preview = limit(16 * 1024);
  return (c, next) => {
    if (c.req.method === "POST" && c.req.path === "/api/products/import-photo") return preview(c, next);
    if (
      (c.req.method === "POST" && c.req.path === "/api/products") ||
      (c.req.method === "PUT" && /^\/api\/products\/[^/]+$/.test(c.req.path))
    )
      return product(c, next);
    return general(c, next);
  };
}

/** API responses are JSON or redirects: nothing in them should load resources, run scripts or be framed. */
export function apiSecurityHeaders(): MiddlewareHandler {
  return secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] },
    referrerPolicy: "no-referrer",
    strictTransportSecurity: "max-age=31536000; includeSubDomains",
    xFrameOptions: "DENY",
    // A route that sets one of these headers itself keeps its own value.
    overwrite: false,
  });
}

export type RateLimits = {
  /** Requests a client may send in one window. */
  requests: number;
  /** State-changing requests a client may send in one window. */
  writes: number;
  windowMs: number;
};

/** Far above what a person at the fridge or an admin doing a count sends; only runaway scripts and floods reach it. */
export const generousRateLimits: RateLimits = { requests: 1200, writes: 240, windowMs: 60_000 };

const maxTrackedClients = 10_000;

/**
 * Counts requests per client in fixed windows and answers 429 with Retry-After past the limit. A client is its session
 * cookie when it has one, otherwise its address. The counts live in this server instance, so each instance enforces the
 * limit on its own: this stops floods, not a determined distributed attacker.
 */
export function limitRequestRates(limits: RateLimits = generousRateLimits, now = Date.now): MiddlewareHandler {
  const windows = new Map<string, { startedAt: number; requests: number; writes: number }>();
  return async (c, next) => {
    const at = now();
    const key = clientKey(c.req.raw.headers);
    let window = windows.get(key);
    if (!window || at - window.startedAt >= limits.windowMs) {
      if (!window && windows.size >= maxTrackedClients) forgetEndedWindows(windows, at, limits.windowMs);
      window = { startedAt: at, requests: 0, writes: 0 };
      windows.set(key, window);
    }
    const writing = !safeMethods.has(c.req.method);
    window.requests += 1;
    if (writing) window.writes += 1;
    if (window.requests > limits.requests || (writing && window.writes > limits.writes)) {
      c.header("Retry-After", String(Math.max(1, Math.ceil((window.startedAt + limits.windowMs - at) / 1000))));
      return c.json({ code: "RATE_LIMITED", error: "För många förfrågningar. Vänta en stund och försök igen." }, 429);
    }
    return next();
  };
}

function forgetEndedWindows(windows: Map<string, { startedAt: number }>, at: number, windowMs: number) {
  for (const [key, window] of windows) if (at - window.startedAt >= windowMs) windows.delete(key);
  // Every tracked client is active: drop the oldest rather than grow without bound.
  for (const key of windows.keys()) {
    if (windows.size < maxTrackedClients) break;
    windows.delete(key);
  }
}

function clientKey(headers: Headers) {
  const session = /(?:^|;\s*)(?:__Host-)?klokkylen_session=([^;]+)/.exec(headers.get("cookie") ?? "")?.[1];
  if (session) return `session:${createHash("sha256").update(session).digest("base64url")}`;
  // Caddy in the web image sets the client's address as the first X-Forwarded-For entry.
  const address = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip");
  return `address:${address ?? "unknown"}`;
}
