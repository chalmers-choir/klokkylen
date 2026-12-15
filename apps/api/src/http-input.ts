import type { Context } from "hono";
import { isJsonObject, isRecordId, listPageSize, maxListPageSize, parseEventTime, parseText } from "@klokkylen/contracts/http-values";

export class RequestError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 = 400) {
    super(message);
  }
}

/** A request that conflicts with the stock as it stands, answered 409 with a code the client can explain. */
export class ConflictError<Code extends string = string> extends Error {
  constructor(readonly code: Code, message: string) {
    super(message);
  }
}

export function readText(value: unknown, label: string, limit: number): string {
  const text = parseText(value, limit);
  if (text === null) throw new RequestError(`${label} ska innehålla 1–${limit} tecken.`);
  return text;
}

export function readObject(value: unknown): Record<string, unknown> {
  if (!isJsonObject(value)) {
    throw new RequestError("Send a JSON object.");
  }
  return value;
}

export function recordId(value: string) {
  if (!isRecordId(value)) throw new RequestError("Record not found.", 404);
  return value.toLowerCase();
}

/**
 * Reads keyset paging from a record list's query: `limit` records (50 by default, at most 500) that come after the
 * record `before` in newest-first order.
 */
export function readListPage(c: Context) {
  const limit = Math.min(Math.max(Math.trunc(Number(c.req.query("limit") ?? listPageSize)) || listPageSize, 1), maxListPageSize);
  const before = c.req.query("before");
  return { limit, before: before === undefined ? undefined : recordId(before) };
}

export async function readBody(c: Context) {
  return readObject(await c.req.json<unknown>().catch(() => undefined));
}

export function readEventTime(value: unknown, label: string): Date {
  const time = parseEventTime(value);
  if (!time) throw new RequestError(`Enter a valid ${label} with a time zone.`);
  return time;
}
