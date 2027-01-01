import { notificationChoicesSchema, notificationSettingsSchema } from "@klokkylen/contracts/notifications";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { localIssuer } from "../auth/sessions";
import type { Viewer, ViewerEnv } from "../auth/viewer";
import { accounts } from "../db/schema";
import { routeErrors } from "../http-errors";
import { readBody, RequestError } from "../http-input";
import { operation as describe } from "../openapi";
import type { NotificationHub } from "./hub";

/** An admin's own notification choices. CSK Hub stores them, and applies them when it delivers. */
export function notificationRoutes(db: PostgresJsDatabase | undefined, hub: NotificationHub | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Det gick inte att nå notisinställningarna." }, 503));

  routes.onError(routeErrors({ failure: { error: "Det gick inte att nå CSK Hub. Försök igen." } }));

  routes.get(
    "/",
    describe({ id: "getNotificationSettings", summary: "The admin's notification choices", response: notificationSettingsSchema }),
    async (c) => {
      const hubUserId = hub && (await findHubUserId(db, c.get("viewer")));
      if (!hubUserId) return c.json({ settings: null });
      return c.json({ settings: { choices: await hub.readChoices(hubUserId), hubSettingsUrl: hub.settingsUrl } });
    },
  );

  routes.put(
    "/",
    describe({
      id: "saveNotificationChoices",
      summary: "Choose which notifications to get",
      body: notificationChoicesSchema,
      response: notificationChoicesSchema,
    }),
    async (c) => {
      const choices = await readBody(c, notificationChoicesSchema);
      const hubUserId = hub && (await findHubUserId(db, c.get("viewer")));
      if (!hubUserId) throw new RequestError("Notiser går inte att använda här.", 409);
      await hub.saveChoices(hubUserId, choices);
      return c.json(choices);
    },
  );

  return routes;
}

/** Local development accounts aren't Hub Users. */
async function findHubUserId(db: PostgresJsDatabase, { accountId }: Viewer) {
  if (!accountId) return undefined;
  const [account] = await db
    .select({ issuer: accounts.issuer, subject: accounts.subject })
    .from(accounts)
    .where(eq(accounts.id, accountId));
  return account && account.issuer !== localIssuer ? account.subject : undefined;
}
