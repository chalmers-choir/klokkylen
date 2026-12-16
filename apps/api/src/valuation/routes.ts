import type postgres from "postgres";
import type { InventoryValuation } from "@klokkylen/contracts/valuation";
import { csvDownload, inventoryCsvCells, inventoryCsvColumns } from "../csv";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { readQuery } from "../http-input";
import { valuationAt, valuationQuery } from "./queries";
import { valuationQuerySchema } from "@klokkylen/contracts/public-wire";
import { routeErrors } from "../http-errors";

export function valuationRoutes(db: PostgresJsDatabase | undefined, client?: postgres.Sql) {
  const routes = new Hono();
  routes.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!db) return c.json({ error: "Valuation database is unavailable." }, 503);
    const { at } = readQuery(c, valuationQuerySchema);
    return c.json(await valuationAt(db, at));
  });
  routes.get("/export.csv", (c) => {
    if (!client) return c.json({ error: "Lagerdatabasen är inte tillgänglig." }, 503);
    const { at, view } = readQuery(c, valuationQuerySchema);
    return csvDownload<{ at: Date; inventory: InventoryValuation["inventory"] }>(
      client, valuationQuery(at, true), "lagervarde", inventoryCsvColumns,
      (row) => inventoryCsvCells(row.at, view, row.inventory[view]),
    );
  });
  routes.onError(routeErrors({ failure: { error: "Could not calculate inventory valuation." } }));
  return routes;
}
