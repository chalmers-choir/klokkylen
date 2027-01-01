import { requestLogger } from "@chalmers-choir/logging/hono";
import { healthSchema, unavailableSchema } from "@klokkylen/contracts/public-wire";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type postgres from "postgres";
import { requireAccess, type ResolveViewer, type ViewerEnv } from "./auth/viewer";
import { registerBrowserErrors } from "./browser-errors";
import { catalogueRoutes } from "./catalogue/routes";
import { klokkylen } from "./db/schema";
import { fridgeRoutes } from "./fridge/routes";
import { historyRoutes } from "./history/routes";
import { apiSecurityHeaders, limitRequestBodies, limitRequestRates, rejectCrossSiteWrites, type RateLimits } from "./http-security";
import { liquorRoutes } from "./liquor/routes";
import { log } from "./log";
import type { NotificationGroups } from "./notifications/groups";
import type { NotificationHub } from "./notifications/hub";
import { notificationRoutes } from "./notifications/routes";
import { operation } from "./openapi";
import { isStorageCleanupRequest } from "./ops/maintenance";
import type { OpsReceiver } from "./ops/receiver";
import { opsRoutes } from "./ops/routes";
import { recordRoutes } from "./records/routes";
import { reportRoutes } from "./reports/routes";
import type { Release } from "./runtime";
import { shoppingListRoutes } from "./shopping-list/routes";
import { stockCountRoutes } from "./stock-counts/routes";
import { stockPurchaseRoutes } from "./stock-purchases/routes";
import { supplierRoutes } from "./suppliers/routes";
import { valuationRoutes } from "./valuation/routes";
import { wishRoutes } from "./wishes/routes";
import { writeOffRoutes } from "./write-offs/routes";

export type AppOptions = {
  /** What `/api/health` reports as running. */
  release?: Release;
  productStorage?: import("@chalmers-choir/storage").Storage;
  receiptStorage?: import("./stock-purchases/receipt-storage").ReceiptFiles;
  resolveViewer: ResolveViewer;
  /** Public origins that may send state-changing requests besides the request URL's own, such as `APP_ORIGIN`. */
  trustedOrigins?: readonly string[];
  /** Validated public origin; absent disables anonymous browser exception reports. */
  browserErrorOrigin?: string;
  /** Sign-in, session and sign-out routes. They don't require a session. */
  authRoutes?: Hono;
  /** Separate machine-bearer-only routes for CSK Ops. */
  ops?: OpsReceiver;
  /** Notifies admins through CSK Hub. Without it, reports and wishes only show up in Klokkylen. */
  notifications?: { hub: NotificationHub; groups: NotificationGroups };
  /** Per-client request limits; generous by default. */
  rateLimits?: RateLimits;
};

/** Fails when the database hangs, so that the health check answers in time. */
async function withTimeout<T>(work: PromiseLike<T>, ms = 3000) {
  let timer: Timer | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function createApp(
  client: ReturnType<typeof postgres> | undefined,
  {
    notifications,
    resolveViewer,
    authRoutes,
    ops,
    trustedOrigins,
    browserErrorOrigin,
    rateLimits,
    productStorage,
    receiptStorage,
    release = { version: "dev" },
  }: AppOptions,
) {
  const db = client ? drizzle({ client }) : undefined;
  const app = new Hono<ViewerEnv>().basePath("/api");
  app.use("*", requestLogger(log));
  app.use("/ops/*", (c, next) => {
    c.header("Cache-Control", "no-store");
    return next();
  });
  app.use("*", apiSecurityHeaders(), limitRequestRates(rateLimits));
  // The public startup reporting endpoint owns its exact-origin check and bounded streaming body reader.
  registerBrowserErrors(app, browserErrorOrigin);
  app.use("*", rejectCrossSiteWrites(trustedOrigins));
  // Only the explicit machine command uses its own stricter authenticated streaming reader.
  const bodyLimit = limitRequestBodies();
  app.use("*", (c, next) => (isStorageCleanupRequest(c.req.method, c.req.path) ? next() : bodyLimit(c, next)));
  app.onError((error, c) => {
    log.error("request.failed", { err: error });
    return c.json({ error: "The request could not be completed." }, 500);
  });
  if (authRoutes) app.route("/auth", authRoutes);
  // The entire Ops path has its own fail-closed machine authentication, never a browser session.
  app.route("/ops", opsRoutes(ops));

  // Fridge interactions and wish submissions are available to members. Inventory management requires admin access.
  app.use(
    "*",
    requireAccess(resolveViewer, {
      publicPaths: ["/api/auth/*", "/api/health"],
      memberPaths: ["/api/products/fridge", "/api/products/fridge/*", "/api/wishes/submit"],
    }),
  );

  app.route("/products", fridgeRoutes(db, notifications?.groups));
  app.route("/products", catalogueRoutes(db, productStorage));
  app.route("/stock-counts", stockCountRoutes(db));
  app.route("/reports", reportRoutes(db));
  app.route("/wishes", wishRoutes(db, notifications?.groups));
  app.route("/notification-settings", notificationRoutes(db, notifications?.hub));
  app.route("/shopping-list", shoppingListRoutes(db));
  app.route("/stock-purchases", stockPurchaseRoutes(db, receiptStorage));
  app.route("/records", recordRoutes(db, client));
  app.route("/waste", writeOffRoutes(db, "waste"));
  app.route("/representation", writeOffRoutes(db, "representation"));
  app.route("/suppliers", supplierRoutes(db));
  app.route("/liquor", liquorRoutes(db));
  app.route("/valuation", valuationRoutes(db, client));
  app.route("/history", historyRoutes(db, client));

  // The health check every CSK app serves. version is the release the image was built from, so
  // csk-infra's post-deploy check can wait for a new one.
  app.get(
    "/health",
    operation({
      id: "getHealth",
      summary: "Whether the API can use its database, and its version and environment",
      response: healthSchema,
      failures: { 503: { description: "The database does not answer", response: unavailableSchema } },
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      if (!db) {
        log.error("health.failed", { reason: "database_not_configured" });
        return c.json({ status: "unavailable", ...release }, 503);
      }

      try {
        const result = await withTimeout(
          db.execute<{ ready: boolean }>(sql`
        select exists (
          select 1 from information_schema.schemata where schema_name = ${klokkylen.schemaName}
        ) as ready
      `),
        );
        if (result[0]?.ready) {
          return c.json({ status: "ok", ...release }, 200);
        }
        log.error("health.failed", { reason: "schema_missing" });
      } catch (error) {
        log.error("health.failed", { reason: "query_failed", err: error });
      }

      return c.json({ status: "unavailable", ...release }, 503);
    },
  );

  return app;
}
