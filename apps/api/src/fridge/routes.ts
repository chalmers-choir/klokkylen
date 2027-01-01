import { fridgeListSchema } from "@klokkylen/contracts/catalogue-wire";
import { savedIdSchema } from "@klokkylen/contracts/http-values";
import { textSchema } from "@klokkylen/contracts/http-values";
import { heartSchema } from "@klokkylen/contracts/public-wire";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import * as z from "zod";
import { signInRequired, type ViewerEnv } from "../auth/viewer";
import { setDrinkHeart } from "../hearts/hearts";
import { routeErrors } from "../http-errors";
import { readBody, readQuery, recordId } from "../http-input";
import { log } from "../log";
import type { NotificationGroups } from "../notifications/groups";
import { operation as describe } from "../openapi";
import { addEmptyReport } from "../reports/reports";
import { readFridgeDrinks } from "./drinks";

const fridgeQuerySchema = z.object({ barcode: textSchema(128).optional() });

export function fridgeRoutes(db: PostgresJsDatabase | undefined, notifications?: NotificationGroups) {
  const routes = new Hono<ViewerEnv>();
  // The catalogue mount handles database unavailability for all legacy /products paths.
  if (!db) return routes;

  routes.use("/fridge/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });

  routes.onError(routeErrors({ failure: { error: "Det gick inte att nå kylen. Försök igen." } }));

  routes.get(
    "/fridge",
    describe({
      id: "listFridgeDrinks",
      summary: "Drinks shown to members, with availability",
      query: fridgeQuerySchema,
      response: fridgeListSchema,
    }),
    async (c) => {
      const { barcode } = readQuery(c, fridgeQuerySchema);
      return c.json(await readFridgeDrinks(db, c.get("viewer").accountId, barcode));
    },
  );

  routes.post(
    "/fridge/:id/empty-report",
    describe({ id: "reportDrinkEmpty", summary: "Report a drink as empty", response: savedIdSchema, status: 201 }),
    async (c) => {
      const accountId = c.get("viewer").accountId;
      if (!accountId) return c.json(signInRequired, 401);
      const report = await addEmptyReport(db, recordId(c.req.param("id")), accountId);
      log.info("empty_report.created", { reportId: report.id, actorId: accountId });
      notifications?.add("empty-report", report.id);
      return c.json({ id: report.id }, 201);
    },
  );

  routes.put(
    "/fridge/:id/heart",
    describe({ id: "setDrinkHeart", summary: "Heart a drink or take the heart back", body: heartSchema, response: heartSchema }),
    async (c) => {
      const accountId = c.get("viewer").accountId;
      if (!accountId) return c.json(signInRequired, 401);
      const productId = recordId(c.req.param("id"));
      const { hearted } = await readBody(c, heartSchema);
      await setDrinkHeart(db, productId, accountId, hearted);
      return c.json({ hearted });
    },
  );

  return routes;
}
