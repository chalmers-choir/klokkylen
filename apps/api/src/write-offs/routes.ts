import { representationBodySchema, wasteBodySchema, writeOffListSchema, writeOffSchema } from "@klokkylen/contracts/write-off-wire";
import { parseWriteOffBody } from "@klokkylen/contracts/write-off-wire";
import { type WriteOffErrorBody, type WriteOffErrorCode, type WriteOffKind } from "@klokkylen/contracts/write-offs";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type { ViewerEnv } from "../auth/viewer";
import { routeErrors } from "../http-errors";
import { RequestError, readJson, readListPage, recordId, pageQuerySchema } from "../http-input";
import { inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { log } from "../log";
import { operation as describe } from "../openapi";
import { listWriteOffs, writeOffDetails } from "./queries";
import { saveWriteOff } from "./save";

function failure(code: WriteOffErrorCode, error: string): WriteOffErrorBody {
  return { code, error };
}

/** Routes of one write-off kind: list, detail and save. Voiding goes through the generic `/records/:id/void`. */
export function writeOffRoutes(db: PostgresJsDatabase | undefined, kind: WriteOffKind) {
  const routes = new Hono<ViewerEnv>();
  const name = kind === "waste" ? "Waste" : "Representation";
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("WRITE_OFFS_UNAVAILABLE", "Stock database is unavailable."), 503));
  routes.onError(
    routeErrors({
      failure: failure("WRITE_OFF_REQUEST_FAILED", "Could not complete the request."),
      codeRequestErrors: true,
    }),
  );

  routes.get(
    "/",
    describe({ id: `list${name}`, summary: "Write-offs of one kind, newest first", query: pageQuerySchema, response: writeOffListSchema }),
    async (c) => c.json(await listWriteOffs(db, kind, readListPage(c))),
  );

  routes.get("/:id", describe({ id: `get${name}`, summary: "One write-off", response: writeOffSchema }), async (c) => {
    const id = recordId(c.req.param("id"));
    return c.json(
      await db.transaction((tx) => writeOffDetails(tx, kind, id), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      }),
    );
  });

  routes.post(
    "/",
    describe({
      id: `save${name}`,
      summary: "Save a write-off",
      body: kind === "waste" ? wasteBodySchema : representationBodySchema,
      idempotent: true,
      response: writeOffSchema,
      status: 201,
    }),
    async (c) => {
      const parsed = parseWriteOffBody(kind, await readJson(c));
      if ("error" in parsed) throw new RequestError(parsed.error, parsed.status);
      const input = parsed.value;
      const { accountId } = c.get("viewer");
      const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, `${kind}-record`, input);
      const saved = await withInventoryOperation(db, operation, async (tx) =>
        writeOffDetails(tx, kind, await saveWriteOff(tx, kind, input, accountId)),
      );
      log.info("write_off.saved", { recordId: saved.id, kind, actorId: accountId });
      return c.json(saved, 201);
    },
  );

  return routes;
}
