import { type BottleActionKind, type BottleActionResult, type LiquorErrorBody, type LiquorErrorCode } from "@klokkylen/contracts/liquor";
import {
  bottleActionBodySchema,
  bottleActionResultSchema,
  liquorProductDetailSchema,
  liquorProductListSchema,
} from "@klokkylen/contracts/liquor-wire";
import { parseBottleActionBody, type BottleActionInput } from "@klokkylen/contracts/liquor-wire";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type { ViewerEnv } from "../auth/viewer";
import { routeErrors } from "../http-errors";
import { ConflictError, RequestError, readJson, recordId } from "../http-input";
import { inventoryOperation, withInventoryOperation } from "../inventory/operations";
import type { InventoryTransaction } from "../inventory/transaction";
import { bottleRemainingAt, post, recordTimes } from "../ledger";
import { log } from "../log";
import { operation as describe } from "../openapi";
import { bottleProduct, isLiquorProduct, listLiquor, liquorBottle, productLiquorBottles } from "./queries";

/** A bottle that can't take the action, such as Töm on a bottle that is already empty. */
class BottleConflict extends ConflictError<"BOTTLE_ALREADY_OPENED" | "BOTTLE_EMPTY"> {}

function failure(code: LiquorErrorCode, error: string): LiquorErrorBody {
  return { code, error };
}

/**
 * Saves Öppna or Töm for a bottle that has liquor left at the effective time. Öppna marks the bottle opened and
 * posts nothing; Töm posts the bottle down to 0 ml. Both are records that can be voided.
 */
async function saveBottleAction(
  tx: InventoryTransaction,
  kind: BottleActionKind,
  bottleId: string,
  input: BottleActionInput,
  accountId: string | null,
): Promise<BottleActionResult> {
  const times = await recordTimes(tx, input);
  const { effectiveAt } = times;
  const bottle = await liquorBottle(tx, bottleId);
  const productId = await bottleProduct(tx, bottleId);
  if (!bottle || !productId) throw new RequestError("Bottle not found.", 404);
  if ((await bottleRemainingAt(tx, bottleId, effectiveAt)) <= 0) {
    throw new BottleConflict("BOTTLE_EMPTY", "The bottle is empty at that time.");
  }
  if (kind === "bottle-opening" && bottle.openedAt && new Date(bottle.openedAt) <= effectiveAt)
    throw new BottleConflict("BOTTLE_ALREADY_OPENED", "The bottle is already opened.");

  const { id } = await post(
    tx,
    {
      kind,
      effectiveAt,
      backdatingReason: input.backdatingReason,
      note: null,
      accountId,
      lines: [{ productId, quantity: 0, unitCostMinor: 0, bottleId, note: null }],
    },
    times,
  );
  return { id, kind, bottle: (await liquorBottle(tx, bottleId))! };
}

export function liquorRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("LIQUOR_UNAVAILABLE", "Liquor database is unavailable."), 503));
  routes.onError(
    routeErrors({
      failure: failure("LIQUOR_REQUEST_FAILED", "Could not complete the liquor request."),
      codeRequestErrors: true,
    }),
  );

  routes.get(
    "/",
    describe({ id: "listLiquorProducts", summary: "Liquor products with their remaining volume", response: liquorProductListSchema }),
    async (c) => c.json(await listLiquor(db)),
  );

  routes.get(
    "/:productId",
    describe({ id: "getLiquorProduct", summary: "A liquor product's bottles", response: liquorProductDetailSchema }),
    async (c) => {
      const productId = recordId(c.req.param("productId"));
      const detail = await db.transaction(
        async (tx) => {
          if (!(await isLiquorProduct(tx, productId))) throw new RequestError("Liquor product not found.", 404);
          return { bottles: await productLiquorBottles(tx, productId) };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
      return c.json(detail);
    },
  );

  for (const [path, kind] of [
    ["/bottles/:id/opening", "bottle-opening"],
    ["/bottles/:id/emptying", "bottle-emptying"],
  ] as const) {
    routes.post(
      path,
      describe({
        id: kind === "bottle-opening" ? "openBottle" : "emptyBottle",
        summary: "Open or empty a bottle",
        body: bottleActionBodySchema,
        idempotent: true,
        response: bottleActionResultSchema,
        status: 201,
      }),
      async (c) => {
        const bottleId = recordId(c.req.param("id"));
        const parsed = parseBottleActionBody(await readJson(c));
        if ("error" in parsed) throw new RequestError(parsed.error);
        const { accountId } = c.get("viewer");
        const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, kind, { bottleId, ...parsed.value });
        const result = await withInventoryOperation(db, operation, (tx) => saveBottleAction(tx, kind, bottleId, parsed.value, accountId));
        log.info(kind === "bottle-opening" ? "bottle.opened" : "bottle.emptied", { bottleId, actorId: accountId });
        return c.json(result, 201);
      },
    );
  }

  return routes;
}
