import { quantitySchema } from "@klokkylen/contracts/ledger-wire";
import { asc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import * as v from "valibot";
import { auditActorName } from "../auth/audit-actor-name";
import { signInRequired, type ViewerEnv } from "../auth/viewer";
import { emptyReports, products } from "../db/schema";
import { routeErrors } from "../http-errors";
import { readBody, recordId } from "../http-input";
import { InventoryOperationConflict, inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { pendingReport } from "./reports";
import { resolveEmptyReport } from "./resolve";

export function reportRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Det gick inte att nå rapporterna." }, 503));

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError(
    routeErrors({
      failure: { error: "Det gick inte att hantera rapporten." },
      expected: (error) =>
        error instanceof InventoryOperationConflict
          ? {
              status: 409,
              body: { code: error.code, error: "Sparförsöket matchar en tidigare begäran. Ladda om rapporterna och försök igen." },
            }
          : undefined,
    }),
  );

  routes.get("/", async (c) =>
    c.json(
      await db
        .select({
          id: emptyReports.id,
          productId: emptyReports.productId,
          productName: products.name,
          reportedAt: emptyReports.reportedAt,
          reportedBy: auditActorName(emptyReports.actorName),
        })
        .from(emptyReports)
        .innerJoin(products, eq(products.id, emptyReports.productId))
        .where(pendingReport)
        .orderBy(asc(emptyReports.reportedAt), asc(emptyReports.id)),
    ),
  );

  routes.post("/:id/resolution", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const id = recordId(c.req.param("id"));
    const resolution = await readBody(
      c,
      v.variant("decision", [
        v.object({ decision: v.literal("confirmed") }),
        v.object({ decision: v.literal("denied"), quantity: quantitySchema }),
      ]),
    );
    const input = { id, decision: resolution.decision, quantity: resolution.decision === "confirmed" ? 0 : resolution.quantity };
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "empty-report-resolution", input);
    const count = await withInventoryOperation(db, operation, (tx) => resolveEmptyReport(tx, { ...input, accountId }));
    return c.json(count, 201);
  });

  return routes;
}
