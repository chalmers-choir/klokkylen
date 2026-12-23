import { AsyncLocalStorage } from "node:async_hooks";
import type { MiddlewareHandler } from "hono";
import { matchedRoutes, routePath } from "hono/route";

type Signal =
  | "database-ready"
  | "database-schema-missing"
  | "database-query-failed"
  | "database-unconfigured"
  | "hub-renewal-required"
  | "hub-start-failed"
  | "hub-callback-failed"
  | "hub-sign-in-completed"
  | "hub-role-recheck-failed"
  | "hub-role-recheck-completed";

type Event = { requestId: string } & (
  | { event: "request"; method: string; route: string; status: number; durationMs: number }
  | { event: "unexpected-error"; errorName: string; sqlState?: string }
  | { event: Signal }
);

export type Observe = (event: Event) => void;

const observation = new AsyncLocalStorage<{ requestId: string; observe: Observe }>();
const httpMethods = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

export function signal(event: Signal) {
  const request = observation.getStore();
  request?.observe({ event, requestId: request.requestId });
}

/**
 * Records a request that failed unexpectedly. Only the error class and, for a PostgreSQL error, its SQLSTATE are
 * kept: messages can carry request data, so they never reach the logs.
 */
export function reportError(error: unknown) {
  const request = observation.getStore();
  if (!request) return;
  const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
  const errorName = cause instanceof Error ? cause.constructor.name : typeof cause;
  const code = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
  request.observe({
    event: "unexpected-error",
    requestId: request.requestId,
    errorName,
    ...(typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) && { sqlState: code }),
  });
}

/** Gives work outside a request, such as a scheduled clean-up, its own ID so its errors reach the logs too. */
export function observeWork<T>(observe: Observe, work: () => Promise<T>) {
  return observation.run({ requestId: crypto.randomUUID(), observe }, work);
}

export function observeRequests(observe: Observe): MiddlewareHandler {
  return async (c, next) => {
    const requestId = crypto.randomUUID();
    const start = performance.now();
    c.header("X-Request-ID", requestId);
    await observation.run({ requestId, observe }, next);
    c.header("X-Request-ID", requestId);
    observe({
      event: "request",
      requestId,
      method: httpMethods.has(c.req.method) ? c.req.method : "OTHER",
      // Registered route patterns contain no request parameters, search strings or credentials.
      route:
        matchedRoutes(c)
          .filter(({ path }) => !path.endsWith("*"))
          .at(-1)?.path ??
        routePath(c, -1) ??
        "unmatched",
      status: c.res.status,
      durationMs: Math.round(performance.now() - start),
    });
  };
}
