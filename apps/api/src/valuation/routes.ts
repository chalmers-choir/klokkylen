import { valuationQuerySchema, valuationSchema } from "@klokkylen/contracts/public-wire";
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
import { valuationAt, valuationQuery } from "./queries";

export function valuationRoutes(db: PostgresJsDatabase | undefined, client?: postgres.Sql) {
  const routes = new Hono<ViewerEnv>();
  routes.get(
    "/",
    describe({ id: "getValuation", summary: "Inventory value at a time", query: valuationQuerySchema, response: valuationSchema }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      if (!db) return c.json({ error: "Valuation database is unavailable." }, 503);
      const { at } = readQuery(c, valuationQuerySchema);
      return c.json(await valuationAt(db, at));
    },
  );
  routes.get(
    "/export.csv",
    describe({ id: "exportValuation", summary: "Inventory value at a time, as CSV", query: valuationQuerySchema, response: "csv" }),
    (c) => {
      if (!client) return c.json({ error: "Lagerdatabasen är inte tillgänglig." }, 503);
      const { at, view } = readQuery(c, valuationQuerySchema);
      log.info("export.downloaded", { file: "lagervarde", actorId: c.get("viewer").accountId });
      return csvDownload<{ at: Date; inventory: InventoryValuation["inventory"] }>(
        client,
        valuationQuery(at, true),
        "lagervarde",
        inventoryCsvColumns,
        (row) => inventoryCsvCells(row.at, view, row.inventory[view]),
      );
    },
  );
  routes.onError(routeErrors({ failure: { error: "Could not calculate inventory valuation." } }));
  return routes;
}
