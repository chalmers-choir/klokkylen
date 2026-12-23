import { historyQuerySchema, historySchema } from "@klokkylen/contracts/public-wire";
import type { InventoryValuation } from "@klokkylen/contracts/valuation";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type postgres from "postgres";
import type { ViewerEnv } from "../auth/viewer";
import { csvDownload, inventoryCsvCells, inventoryCsvColumns } from "../csv";
import { routeErrors } from "../http-errors";
import { readQuery } from "../http-input";
import { log } from "../log";
import { operation as describe } from "../openapi";
import { inventoryHistory, historyExportQuery } from "./inventory";

export function historyRoutes(db: PostgresJsDatabase | undefined, client?: postgres.Sql) {
  const routes = new Hono<ViewerEnv>();
  routes.get(
    "/",
    describe({
      id: "getHistory",
      summary: "Inventory value, estimated profit and top sellers over a period",
      query: historyQuerySchema,
      response: historySchema,
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      const { range } = readQuery(c, historyQuerySchema);
      if (!db) return c.json({ error: "History database is unavailable." }, 503);
      return c.json(await inventoryHistory(db, range));
    },
  );
  routes.get(
    "/export.csv",
    describe({
      id: "exportHistory",
      summary: "Inventory value, estimated profit and top sellers over a period, as CSV",
      query: historyQuerySchema,
      response: "csv",
    }),
    (c) => {
      if (!client) return c.json({ error: "Lagerdatabasen är inte tillgänglig." }, 503);
      const { range, view } = readQuery(c, historyQuerySchema);
      log.info("export.downloaded", { file: "historik", actorId: c.get("viewer").accountId });
      return csvDownload<{ at: Date; inventory: InventoryValuation["inventory"] }>(
        client,
        historyExportQuery(range),
        "historik",
        inventoryCsvColumns,
        (row) => inventoryCsvCells(row.at, view, row.inventory[view]),
      );
    },
  );
  routes.onError(routeErrors({ failure: { error: "Could not load inventory history." } }));
  return routes;
}
