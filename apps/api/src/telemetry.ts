import { log } from "./log";

const levels = {
  "database-schema-missing": "error",
  "database-query-failed": "error",
  "database-unconfigured": "error",
  "hub-renewal-required": "info",
  "hub-start-failed": "error",
  "hub-callback-failed": "warn",
  "hub-sign-in-completed": "audit",
  "hub-role-recheck-failed": "warn",
  "hub-role-recheck-completed": "info",
} as const;

export function signal(event: keyof typeof levels) {
  log[levels[event]](event);
}

/**
 * Records work that failed unexpectedly. Only the error class and, for a PostgreSQL error, its SQLSTATE are kept:
 * messages can carry request data, so they never reach the logs.
 */
export function reportError(error: unknown) {
  const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
  const errorName = cause instanceof Error ? cause.constructor.name : typeof cause;
  const code = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
  log.error("unexpected-error", {
    errorName,
    ...(typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) && { sqlState: code }),
  });
}
