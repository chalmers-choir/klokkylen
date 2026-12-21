import { recordPaths } from "@klokkylen/contracts/ledger";
import { stockCountPaths } from "@klokkylen/contracts/stock-counts";
import { stockPurchasePaths } from "@klokkylen/contracts/stock-purchases";
import { suppliersPath } from "@klokkylen/contracts/suppliers";
import { writeOffPaths } from "@klokkylen/contracts/write-offs";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type postgres from "postgres";
import { requireAccess, type ResolveViewer, type ViewerEnv } from "./auth/viewer";
import { catalogueRoutes } from "./catalogue/routes";
import { klokkylen } from "./db/schema";
import { fridgeRoutes } from "./fridge/routes";
import { historyRoutes } from "./history/routes";
import { apiSecurityHeaders, limitRequestBodies, limitRequestRates, rejectCrossSiteWrites, type RateLimits } from "./http-security";
import { liquorRoutes } from "./liquor/routes";
import { recordRoutes } from "./records/routes";
import { reportRoutes } from "./reports/routes";
import { shoppingListRoutes } from "./shopping-list/routes";
import { stockCountRoutes } from "./stock-counts/routes";
import { stockPurchaseRoutes } from "./stock-purchases/routes";
import { supplierRoutes } from "./suppliers/routes";
import { observeRequests, reportError, signal, type Observe } from "./telemetry";
import { valuationRoutes } from "./valuation/routes";
import { wishRoutes } from "./wishes/routes";
import { writeOffRoutes } from "./write-offs/routes";

export type AppOptions = {
  receiptStorage?: import("./stock-purchases/receipt-storage").Storage;
  resolveViewer: ResolveViewer;
  /** Public origins that may send state-changing requests besides the request URL's own, such as `KLOKKYLEN_ORIGIN`. */
  trustedOrigins?: readonly string[];
  /** Sign-in, renewal, session and sign-out routes. They don't require a session. */
  authRoutes?: Hono;
  observe?: Observe;
  /** Per-client request limits; generous by default. */
  rateLimits?: RateLimits;
};

export function createApp(
  client: ReturnType<typeof postgres> | undefined,
  { resolveViewer, authRoutes, observe, trustedOrigins, rateLimits, receiptStorage }: AppOptions,
) {
  const db = client ? drizzle({ client }) : undefined;
  const app = new Hono<ViewerEnv>().basePath("/api");
  if (observe) app.use("*", observeRequests(observe));
  app.use("*", apiSecurityHeaders(), limitRequestRates(rateLimits), rejectCrossSiteWrites(trustedOrigins), limitRequestBodies());
  app.onError((error, c) => {
    reportError(error);
    return c.json({ error: "The request could not be completed." }, 500);
  });
  if (authRoutes) app.route("/auth", authRoutes);

  // Fridge interactions and wish submissions are available to members. Inventory management requires admin access.
  app.use(
    "*",
    requireAccess(resolveViewer, {
      publicPaths: ["/api/auth/*", "/api/health"],
      memberPaths: ["/api/products/fridge", "/api/products/fridge/*", "/api/wishes/submit"],
    }),
  );

  app.route("/products", fridgeRoutes(db));
  app.route("/products", catalogueRoutes(db));
  app.route(stockCountPaths.base, stockCountRoutes(db));
  app.route("/reports", reportRoutes(db));
  app.route("/wishes", wishRoutes(db));
  app.route("/shopping-list", shoppingListRoutes(db));
  app.route(stockPurchasePaths.base, stockPurchaseRoutes(db, receiptStorage));
  app.route(recordPaths.base, recordRoutes(db, client));
  app.route(writeOffPaths.waste, writeOffRoutes(db, "waste"));
  app.route(writeOffPaths.representation, writeOffRoutes(db, "representation"));
  app.route(suppliersPath, supplierRoutes(db));
  app.route("/liquor", liquorRoutes(db));
  app.route("/valuation", valuationRoutes(db, client));
  app.route("/history", historyRoutes(db, client));

  // The health check every CSK app serves. version is the release the image was built from, so
  // csk-infra's post-deploy check can wait for a new one.
  app.get("/health", async (c) => {
    const version = process.env.APP_VERSION ?? "dev";
    c.header("Cache-Control", "no-store");
    if (!db) {
      signal("database-unconfigured");
      return c.json({ status: "unavailable", version }, 503);
    }

    try {
      const result = await db.execute<{ ready: boolean }>(sql`
        select exists (
          select 1 from information_schema.schemata where schema_name = ${klokkylen.schemaName}
        ) as ready
      `);
      if (result[0]?.ready) {
        signal("database-ready");
        return c.json({ status: "ok", version }, 200);
      }
      signal("database-schema-missing");
    } catch {
      signal("database-query-failed");
    }

    return c.json({ status: "unavailable", version }, 503);
  });

  return app;
}
