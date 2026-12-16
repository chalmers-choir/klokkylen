import { expect, test } from "bun:test";
import { Hono } from "hono";
import { routeErrors } from "./http-errors";
import { ConflictError, RequestError } from "./http-input";
import { InventoryOperationConflict } from "./inventory/operations";
import { LedgerError } from "./ledger";

async function reply(error: Error, options: Parameters<typeof routeErrors>[0]) {
  const app = new Hono().get("/", () => {
    throw error;
  });
  app.onError(routeErrors(options));
  const response = await app.request("/");
  return { status: response.status, body: await response.json() };
}

const failure = { code: "REQUEST_FAILED", error: "Det gick inte." };

test("answers expected errors with their status and message, coded where the route's contract promises codes", async () => {
  expect(await reply(new RequestError("Ange ett namn."), { failure })).toEqual({ status: 400, body: { error: "Ange ett namn." } });
  expect(await reply(new RequestError("Saknas.", 404), { failure, codeRequestErrors: true })).toEqual({
    status: 404,
    body: { code: "NOT_FOUND", error: "Saknas." },
  });
  expect(await reply(new RequestError("Fel.", 409), { failure, codeRequestErrors: true })).toEqual({
    status: 409,
    body: { code: "INVALID_INPUT", error: "Fel." },
  });
  expect(await reply(new InventoryOperationConflict(), { failure })).toMatchObject({
    status: 409,
    body: { code: "OPERATION_KEY_CONFLICT" },
  });
  expect(await reply(new ConflictError("BOTTLE_EMPTY", "Tom."), { failure })).toEqual({
    status: 409,
    body: { code: "BOTTLE_EMPTY", error: "Tom." },
  });
  expect(await reply(new LedgerError("FUTURE_EFFECTIVE_TIME", "Framtid."), { failure })).toEqual({
    status: 400,
    body: { code: "FUTURE_EFFECTIVE_TIME", error: "Framtid." },
  });
  expect(await reply(new LedgerError("RECORD_ALREADY_VOID", "Redan."), { failure })).toMatchObject({ status: 409 });
});

test("lets a route answer its own errors first, and reports anything unexpected without leaking it", async () => {
  const expected = (error: Error) => (error.message === "taken" ? { status: 409 as const, body: { error: "Upptagen." } } : undefined);
  expect(await reply(new Error("taken"), { failure, expected })).toEqual({ status: 409, body: { error: "Upptagen." } });
  expect(await reply(new Error("password=secret"), { failure, expected })).toEqual({ status: 500, body: failure });
});
