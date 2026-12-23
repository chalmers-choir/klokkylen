import {
  inputIdSchema,
  labelField,
  listPageSize,
  maxListPageSize,
  parseInput,
  textSchema,
  type WireSchema,
} from "@klokkylen/contracts/http-values";
import type { Context } from "hono";
import * as z from "zod";

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

/** A request that conflicts with the stock as it stands, answered 409 with a code the client can explain. */
export class ConflictError<Code extends string = string> extends Error {
  constructor(
    readonly code: Code,
    message: string,
  ) {
    super(message);
  }
}

export function readInput<S extends WireSchema>(schema: S, value: unknown): z.output<S> {
  const result = parseInput(schema, value);
  if ("error" in result) throw new RequestError(result.error, result.status);
  return result.value;
}

export function readText(value: unknown, label: string, limit: number): string {
  const result = textSchema(limit).safeParse(value);
  if (!result.success) throw new RequestError(`${label} ska innehålla 1–${limit} tecken.`);
  return result.data;
}

export function recordId(value: string) {
  const result = inputIdSchema.safeParse(value);
  if (!result.success) throw new RequestError(labelField("id"), 404);
  return result.data;
}

export const pageQuerySchema = z.object({
  limit: z
    .string()
    .regex(/^-?\d+$/)
    .transform((value) => Math.min(Math.max(Number(value) || listPageSize, 1), maxListPageSize))
    .optional(),
  before: z.string().optional(),
});

export function readListPage(c: Context) {
  const { limit = listPageSize, before } = readQuery(c, pageQuerySchema);
  if (before !== undefined && !inputIdSchema.safeParse(before).success) throw new RequestError(labelField("sidans startpunkt"), 404);
  return { limit, before: before?.toLowerCase() };
}

export const readJson = (c: Context): Promise<unknown> => c.req.json<unknown>().catch(() => undefined);

export async function readBody<S extends WireSchema>(c: Context, schema: S) {
  return readInput(schema, await readJson(c));
}

export function readQuery<S extends WireSchema>(c: Context, schema: S) {
  return readInput(schema, c.req.query());
}
