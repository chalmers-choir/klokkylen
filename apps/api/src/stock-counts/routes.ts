import { eventTimeSchema } from "@klokkylen/contracts/http-values";
import {
  countableBottleListSchema,
  expectedBottleListSchema,
  expectedStockListSchema,
  stockCountBodySchema,
  stockCountListSchema,
  stockCountSchema,
} from "@klokkylen/contracts/stock-count-wire";
import { type StockCountErrorBody, type StockCountErrorCode } from "@klokkylen/contracts/stock-counts";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import * as z from "zod";
import type { ViewerEnv } from "../auth/viewer";
import { routeErrors } from "../http-errors";
import { readJson, readQuery, readListPage, recordId, pageQuerySchema } from "../http-input";
import { inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { bottlesAt } from "../ledger";
import { log } from "../log";
import { operation as describe } from "../openapi";
import { readStockCountBody } from "./input";
import { expectedStock, listStockCounts, stockCountDetails } from "./queries";
import { saveStockCount } from "./save";

function failure(code: StockCountErrorCode, error: string): StockCountErrorBody {
  return { code, error };
}

const atQuerySchema = z.object({ at: eventTimeSchema.optional() });
const bottlesQuerySchema = z.object({
  ...atQuerySchema.shape,
  view: z.enum(["write-off", "count-review"]).default("count-review"),
});

export function stockCountRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("STOCK_COUNTS_UNAVAILABLE", "Stock database is unavailable."), 503));
  routes.onError(
    routeErrors({
      failure: failure("STOCK_COUNT_REQUEST_FAILED", "Could not complete the stock count request."),
      codeRequestErrors: true,
    }),
  );

  routes.get(
    "/",
    describe({ id: "listStockCounts", summary: "Stock counts, newest first", query: pageQuerySchema, response: stockCountListSchema }),
    async (c) => c.json(await listStockCounts(db, readListPage(c))),
  );

  routes.get(
    "/expected",
    describe({
      id: "listExpectedStock",
      summary: "Every drink's expected stock at a time",
      query: atQuerySchema,
      response: expectedStockListSchema,
    }),
    async (c) => {
      const { at } = readQuery(c, atQuerySchema);
      return c.json(await expectedStock(db, at ?? null));
    },
  );

  routes.get(
    "/bottles",
    describe({
      id: "listCountableBottles",
      summary: "Bottles to count at a time, without their volume",
      query: bottlesQuerySchema,
      response: countableBottleListSchema,
    }),
    async (c) => {
      const { at } = readQuery(c, bottlesQuerySchema);
      const bottles = await bottlesAt(db, at ?? null, "blind-count");
      return c.json(bottles.map(({ remainingMl: _, arrivedAt, ...bottle }) => ({ ...bottle, arrivedAt: arrivedAt.toISOString() })));
    },
  );

  routes.get(
    "/expected-bottles",
    describe({
      id: "listExpectedBottles",
      summary: "Bottles with their expected volume at a time",
      query: bottlesQuerySchema,
      response: expectedBottleListSchema,
    }),
    async (c) => {
      const { at, view } = readQuery(c, bottlesQuerySchema);
      const bottles = await bottlesAt(db, at ?? null, view);
      return c.json(bottles.map(({ arrivedAt, ...bottle }) => ({ ...bottle, arrivedAt: arrivedAt.toISOString() })));
    },
  );

  routes.get("/:id", describe({ id: "getStockCount", summary: "One Stock count", response: stockCountSchema }), async (c) => {
    const id = recordId(c.req.param("id"));
    return c.json(
      await db.transaction((tx) => stockCountDetails(tx, id), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      }),
    );
  });

  routes.post(
    "/",
    describe({
      id: "saveStockCount",
      summary: "Save a Stock count",
      body: stockCountBodySchema,
      idempotent: true,
      response: stockCountSchema,
      status: 201,
    }),
    async (c) => {
      const input = readStockCountBody(await readJson(c));
      const { accountId } = c.get("viewer");
      const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "stock-count-record", input);
      const saved = await withInventoryOperation(db, operation, async (tx) =>
        stockCountDetails(tx, await saveStockCount(tx, input, accountId)),
      );
      log.info("stock_count.saved", { recordId: saved.id, actorId: accountId });
      return c.json({ ...saved, bottles: saved.bottles ?? [] }, 201);
    },
  );

  return routes;
}
