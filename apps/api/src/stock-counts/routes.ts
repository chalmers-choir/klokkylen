import { eventTimeSchema } from "@klokkylen/contracts/http-values";
import { stockCountPaths, type StockCountErrorBody, type StockCountErrorCode } from "@klokkylen/contracts/stock-counts";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import * as v from "valibot";
import type { ViewerEnv } from "../auth/viewer";
import { routeErrors } from "../http-errors";
import { readJson, readQuery, readListPage, recordId } from "../http-input";
import { inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { bottlesAt } from "../ledger";
import { readStockCountBody } from "./input";
import { expectedStock, listStockCounts, stockCountDetails } from "./queries";
import { saveStockCount } from "./save";

function failure(code: StockCountErrorCode, error: string): StockCountErrorBody {
  return { code, error };
}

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

  routes.get("/", async (c) => c.json(await listStockCounts(db, readListPage(c))));

  routes.get(stockCountPaths.expected, async (c) => {
    const { at } = readQuery(c, v.object({ at: v.optional(eventTimeSchema) }));
    return c.json(await expectedStock(db, at ?? null));
  });

  for (const path of [stockCountPaths.bottles, stockCountPaths.expectedBottles]) {
    routes.get(path, async (c) => {
      const { at, view } = readQuery(
        c,
        v.object({
          at: v.optional(eventTimeSchema),
          view: v.optional(v.picklist(["write-off", "count-review"]), "count-review"),
        }),
      );
      const bottles = await bottlesAt(db, at ?? null, path === stockCountPaths.bottles ? "blind-count" : view);
      return c.json(
        bottles.map(({ remainingMl, arrivedAt, ...bottle }) => ({
          ...bottle,
          arrivedAt: arrivedAt.toISOString(),
          ...(path === stockCountPaths.expectedBottles && { remainingMl }),
        })),
      );
    });
  }

  routes.get(stockCountPaths.detail, async (c) => {
    const id = recordId(c.req.param("id"));
    return c.json(
      await db.transaction((tx) => stockCountDetails(tx, id), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      }),
    );
  });

  routes.post("/", async (c) => {
    const input = readStockCountBody(await readJson(c));
    const { accountId } = c.get("viewer");
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "stock-count-record", input);
    const saved = await withInventoryOperation(db, operation, async (tx) =>
      stockCountDetails(tx, await saveStockCount(tx, input, accountId)),
    );
    return c.json({ ...saved, bottles: saved.bottles ?? [] }, 201);
  });

  return routes;
}
