import type postgres from "postgres";
import { inventoryViews, type InventoryValuation, type InventoryView } from "@klokkylen/contracts/valuation";
import { csvDownload, inventoryCsvCells, inventoryCsvColumns } from "../csv";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { readHistoryRange } from "@klokkylen/contracts/history";
import { RequestError } from "../http-input";
import { inventoryHistory, historyExportQuery } from "./inventory";
import { routeErrors } from "../http-errors";

function rangeFrom(value = "30") {
  const range = readHistoryRange(value);
  if (!range) throw new RequestError("Choose a history range of 24 hours, 7, 30, 90, or 365 days, or all time.");
  return range;
}

export function historyRoutes(db: PostgresJsDatabase | undefined, client?: postgres.Sql) {
  const routes = new Hono();
  routes.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    const range = rangeFrom(c.req.query("range"));
    if (!db) return c.json({ error: "History database is unavailable." }, 503);
    return c.json(await inventoryHistory(db, range));
  });
  routes.get("/export.csv", (c) => {
    if (!client) return c.json({ error: "Lagerdatabasen är inte tillgänglig." }, 503);
    const range = rangeFrom(c.req.query("range"));
    const view = c.req.query("view") ?? "drinks";
    if (!(inventoryViews as readonly string[]).includes(view)) throw new RequestError("Välj lagertyp.");
    return csvDownload<{ at: Date; inventory: InventoryValuation["inventory"] }>(
      client, historyExportQuery(range), "historik", inventoryCsvColumns,
      (row) => inventoryCsvCells(row.at, view as InventoryView, row.inventory[view as InventoryView]),
    );
  });
  routes.onError(routeErrors({ failure: { error: "Could not load inventory history." } }));
  return routes;
}
