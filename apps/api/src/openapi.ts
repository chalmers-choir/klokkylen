import type { WireSchema } from "@klokkylen/contracts/http-values";
import type { Handler, MiddlewareHandler } from "hono";
import { findTargetHandler } from "hono/utils/handler";
import type * as z from "zod";

export type Operation = {
  id: string;
  summary: string;
  query?: z.ZodObject;
  body?: WireSchema | "image";
  /** The route accepts an `Idempotency-Key`, so a repeated request returns the first result. */
  idempotent?: boolean;
  /** The JSON of a successful reply, `"csv"` for a download, or nothing for an empty or redirecting one. */
  response?: WireSchema | "csv" | "image";
  status?: 200 | 201 | 204 | 303;
  /** This image endpoint supports authorized HTTP cache revalidation. */
  conditionalImage?: boolean;
  /** Failures with another JSON schema or an empty response, by status. */
  failures?: Record<number, { description: string; response?: WireSchema }>;
};

const operations = new WeakMap<object, Operation>();

/**
 * Describes a route for the OpenAPI specification, which `scripts/generate-openapi.ts` writes. Use the schemas the
 * handler parses with and the wire schema of its reply, so the contract has one source. It does nothing at runtime.
 */
export function operation(description: Operation): MiddlewareHandler {
  const middleware: MiddlewareHandler = (_c, next) => next();
  operations.set(middleware, description);
  return middleware;
}

export function describedOperation(handler: Handler) {
  return operations.get(findTargetHandler(handler));
}
