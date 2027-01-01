import { wishArchiveSchema, wishBodySchema, wishGroupsSchema, wishSavedSchema } from "@klokkylen/contracts/public-wire";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { signInRequired, type ViewerEnv } from "../auth/viewer";
import { drinkWishes, wishGroups } from "../db/schema";
import { routeErrors } from "../http-errors";
import { RequestError, readBody, recordId } from "../http-input";
import type { NotificationGroups } from "../notifications/groups";
import { operation as describe } from "../openapi";
import { activeWishes } from "./queries";

export function wishRoutes(db: PostgresJsDatabase | undefined, notifications?: NotificationGroups) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Det gick inte att nå önskemålen." }, 503));
  const active = isNull(wishGroups.archivedAt);

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError(routeErrors({ failure: { error: "Det gick inte att hantera önskemålet." } }));

  routes.post(
    "/submit",
    describe({
      id: "submitWish",
      summary: "Wish for a Systembolaget product",
      body: wishBodySchema,
      response: wishSavedSchema,
      status: 201,
    }),
    async (c) => {
      const accountId = c.get("viewer").accountId;
      if (!accountId) return c.json(signInRequired, 401);
      const { productUrl: product } = await readBody(c, wishBodySchema);
      const newWish = await db.transaction(async (tx) => {
        // Keep the active group locked until the member wish is saved, including when it already existed.
        const [group] = await tx
          .insert(wishGroups)
          .values(product)
          .onConflictDoUpdate({
            target: wishGroups.productNumber,
            targetWhere: active,
            set: { productNumber: product.productNumber },
          })
          .returning({ id: wishGroups.id });
        if (!group) throw new Error("Wish group save returned no record.");
        const [wish] = await tx
          .insert(drinkWishes)
          .values({ groupId: group.id, accountId })
          .onConflictDoNothing()
          .returning({ groupId: drinkWishes.groupId });
        return wish;
      });
      if (newWish) notifications?.add("wish", newWish.groupId);
      return c.json({ saved: true }, 201);
    },
  );

  routes.get("/", describe({ id: "listWishes", summary: "Wished products", response: wishGroupsSchema }), async (c) =>
    c.json(await activeWishes(db)),
  );

  routes.post(
    "/:id/archive",
    describe({ id: "archiveWish", summary: "Archive a wished product", response: wishArchiveSchema }),
    async (c) => {
      const accountId = c.get("viewer").accountId;
      if (!accountId) return c.json(signInRequired, 401);
      const id = recordId(c.req.param("id"));
      const [archived] = await db
        .update(wishGroups)
        .set({ archivedAt: sql`now()`, archivedBy: accountId })
        .where(and(eq(wishGroups.id, id), active))
        .returning({ id: wishGroups.id });
      if (!archived) throw new RequestError("Önskemålet är inte längre aktivt.", 404);
      return c.json(archived);
    },
  );

  return routes;
}
