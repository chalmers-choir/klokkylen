import type { LedgerErrorCode } from "@klokkylen/contracts/ledger";
import type { ErrorHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ConflictError, RequestError } from "./http-input";
import { InventoryOperationConflict } from "./inventory/operations";
import { LedgerError } from "./ledger";
import { log } from "./log";

/** The JSON body of an error reply. Inventory routes always send a code; the older catalogue-style routes only some. */
export type ErrorBody = { code?: string; error: string };
export type ErrorReply = { status: ContentfulStatusCode; body: ErrorBody };

export const ledgerErrorStatus: Record<LedgerErrorCode, 400 | 409> = {
  FUTURE_EFFECTIVE_TIME: 400,
  REASON_REQUIRED: 400,
  RECORD_ALREADY_VOID: 409,
};

type RouteErrorOptions = {
  /** The reply when the request fails unexpectedly. The error itself is logged, never sent. */
  failure: ErrorBody;
  /** Give invalid input the code `INVALID_INPUT`, or `NOT_FOUND` for 404, as the inventory route contracts promise. */
  codeRequestErrors?: boolean;
  /** Replies for errors only this route expects, checked before the shared ones. */
  expected?: (error: Error) => ErrorReply | undefined;
};

/** One error handler for every feature route: expected errors become their replies, anything else a logged 500. */
export function routeErrors({ failure, codeRequestErrors = false, expected }: RouteErrorOptions): ErrorHandler {
  return (error, c) => {
    const reply = expected?.(error) ?? expectedReply(error, codeRequestErrors);
    if (reply) return c.json(reply.body, reply.status);
    log.error("request.failed", { err: error });
    return c.json(failure, 500);
  };
}

function expectedReply(error: Error, codeRequestErrors: boolean): ErrorReply | undefined {
  if (error instanceof InventoryOperationConflict) return { status: 409, body: { code: error.code, error: error.message } };
  if (error instanceof RequestError) {
    const code = error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT";
    return { status: error.status, body: codeRequestErrors ? { code, error: error.message } : { error: error.message } };
  }
  if (error instanceof ConflictError) return { status: 409, body: { code: error.code, error: error.message } };
  if (error instanceof LedgerError) return { status: ledgerErrorStatus[error.code], body: { code: error.code, error: error.message } };
  return undefined;
}
