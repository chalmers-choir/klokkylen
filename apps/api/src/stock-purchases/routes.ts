import { stockPurchaseBodySchema, stockPurchaseListSchema, stockPurchaseSchema } from "@klokkylen/contracts/stock-purchase-wire";
import { type StockPurchaseErrorBody, type StockPurchaseErrorCode } from "@klokkylen/contracts/stock-purchases";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type { ViewerEnv } from "../auth/viewer";
import { routeErrors } from "../http-errors";
import { readJson, readListPage, recordId, pageQuerySchema } from "../http-input";
import { inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { log } from "../log";
import { operation as describe } from "../openapi";
import { readStockPurchaseBody } from "./input";
import { listStockPurchases, stockPurchaseDetails } from "./queries";
import { mountReceiptRoutes } from "./receipt-routes";
import type { ReceiptFiles } from "./receipt-storage";
import { saveStockPurchase } from "./save";

function failure(code: StockPurchaseErrorCode, error: string): StockPurchaseErrorBody {
  return { code, error };
}

export function stockPurchaseRoutes(db: PostgresJsDatabase | undefined, storage?: ReceiptFiles) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("STOCK_PURCHASES_UNAVAILABLE", "Stock database is unavailable."), 503));
  routes.onError(
    routeErrors({
      failure: failure("STOCK_PURCHASE_REQUEST_FAILED", "Could not complete the stock purchase request."),
      codeRequestErrors: true,
    }),
  );

  routes.get(
    "/",
    describe({
      id: "listStockPurchases",
      summary: "Stock purchases, newest first",
      query: pageQuerySchema,
      response: stockPurchaseListSchema,
    }),
    async (c) => c.json(await listStockPurchases(db, readListPage(c))),
  );

  routes.get("/:id", describe({ id: "getStockPurchase", summary: "One Stock purchase", response: stockPurchaseSchema }), async (c) => {
    const id = recordId(c.req.param("id"));
    return c.json(
      await db.transaction((tx) => stockPurchaseDetails(tx, id), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      }),
    );
  });

  routes.post(
    "/",
    describe({
      id: "saveStockPurchase",
      summary: "Save a Stock purchase",
      body: stockPurchaseBodySchema,
      idempotent: true,
      response: stockPurchaseSchema,
      status: 201,
    }),
    async (c) => {
      const input = readStockPurchaseBody(await readJson(c));
      const { accountId } = c.get("viewer");
      const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "stock-purchase-record", input);
      const saved = await withInventoryOperation(db, operation, async (tx) =>
        stockPurchaseDetails(tx, await saveStockPurchase(tx, input, accountId)),
      );
      log.info("stock_purchase.saved", { recordId: saved.id, actorId: accountId });
      return c.json(saved, 201);
    },
  );

  mountReceiptRoutes(routes, db, storage);
  return routes;
}
