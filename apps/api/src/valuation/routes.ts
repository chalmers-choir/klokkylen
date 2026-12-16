import type postgres from "postgres";
import { inventoryViews, type InventoryValuation, type InventoryView } from "@klokkylen/contracts/valuation";
import { csvDownload, inventoryCsvCells, inventoryCsvColumns } from "../csv";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { RequestError, readEventTime } from "../http-input";
import { valuationAt, valuationQuery } from "./queries";
import { routeErrors } from "../http-errors";

export function valuationRoutes(db: PostgresJsDatabase | undefined, client?: postgres.Sql) {
  const routes = new Hono();
  routes.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!db) return c.json({ error: "Valuation database is unavailable." }, 503);
    const requestedAt = c.req.query("at");
    const at = requestedAt === undefined ? undefined : readEventTime(requestedAt, "valuation time");
    return c.json(await valuationAt(db, at));
  });
  routes.get("/export.csv", (c) => {
    if (!client) return c.json({ error: "Lagerdatabasen är inte tillgänglig." }, 503);
    const requestedAt = c.req.query("at");
    const at = requestedAt === undefined ? undefined : readEventTime(requestedAt, "valuation time");
    const view = c.req.query("view") ?? "drinks";
    if (!(inventoryViews as readonly string[]).includes(view)) throw new RequestError("Välj lagertyp.");
    return csvDownload<{ at: Date; inventory: InventoryValuation["inventory"] }>(
      client, valuationQuery(at, true), "lagervarde", inventoryCsvColumns,
      (row) => inventoryCsvCells(row.at, view as InventoryView, row.inventory[view as InventoryView]),
    );
  });
  routes.onError(routeErrors({ failure: { error: "Could not calculate inventory valuation." } }));
  return routes;
}
