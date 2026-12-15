import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { readEventTime } from "../http-input";
import { valuationAt } from "./queries";
import { routeErrors } from "../http-errors";

export function valuationRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono();
  routes.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!db) return c.json({ error: "Valuation database is unavailable." }, 503);
    const requestedAt = c.req.query("at");
    const at = requestedAt === undefined ? undefined : readEventTime(requestedAt, "valuation time");
    return c.json(await valuationAt(db, at));
  });
  routes.onError(routeErrors({ failure: { error: "Could not calculate inventory valuation." } }));
  return routes;
}
