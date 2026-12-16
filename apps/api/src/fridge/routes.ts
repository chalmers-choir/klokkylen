import { textSchema } from "@klokkylen/contracts/http-values";
import { heartSchema } from "@klokkylen/contracts/public-wire";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import * as v from "valibot";
import { signInRequired, type ViewerEnv } from "../auth/viewer";
import { setDrinkHeart } from "../hearts/hearts";
import { routeErrors } from "../http-errors";
import { readBody, readQuery, recordId } from "../http-input";
import { addEmptyReport } from "../reports/reports";
import { readFridgeDrinks } from "./drinks";

export function fridgeRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  // The catalogue mount handles database unavailability for all legacy /products paths.
  if (!db) return routes;

  routes.use("/fridge/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });

  routes.onError(routeErrors({ failure: { error: "Det gick inte att nå kylen. Försök igen." } }));

  routes.get("/fridge", async (c) => {
    const { barcode } = readQuery(c, v.object({ barcode: v.optional(textSchema(128)) }));
    return c.json(await readFridgeDrinks(db, c.get("viewer").accountId, barcode));
  });

  routes.post("/fridge/:id/empty-report", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const report = await addEmptyReport(db, recordId(c.req.param("id")), accountId);
    return c.json({ id: report.id }, 201);
  });

  routes.put("/fridge/:id/heart", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const productId = recordId(c.req.param("id"));
    const { hearted } = await readBody(c, heartSchema);
    await setDrinkHeart(db, productId, accountId, hearted);
    return c.json({ hearted });
  });

  return routes;
}
