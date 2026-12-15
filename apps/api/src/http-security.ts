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
    const crossSite = site !== undefined
      ? site !== "same-origin" && site !== "none"
      // A proxy may rewrite Host, so the configured public origin also counts as this origin.
      : origin !== undefined && origin !== new URL(c.req.url).origin && !trustedOrigins.includes(origin);
    if (crossSite) return c.json({ code: "CROSS_SITE_REQUEST", error: "The request must come from Klokkylen." }, 403);
    return next();
  };
}

/** Caps request bodies so a signed-in client cannot make the API buffer arbitrary amounts of data. */
export function limitRequestBodies(): MiddlewareHandler {
  return bodyLimit({
    maxSize: maxRequestBytes,
    onError: (c) => c.json({ code: "PAYLOAD_TOO_LARGE", error: "The request is too large." }, 413),
  });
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
