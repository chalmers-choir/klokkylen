import { imageActionResultSchema, imageActionSchema, imagesSchema, ticketSchema, uploadSchema } from "@klokkylen/contracts/receipt-images";
import { and, eq, isNotNull, isNull, gt, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Hono } from "hono";
import type { ViewerEnv } from "../auth/viewer";
import { purchaseReceipts, receiptImages as images } from "../db/schema";
import { readInput, readJson, recordId, RequestError } from "../http-input";
import { log } from "../log";
import { operation as describe } from "../openapi";
import { stagingKey, storeVerified, verifyUpload, type Storage } from "./receipt-storage";

const receiptPath = "/:id/images";
const receiptEvents = {
  finish: "receipt.saved",
  remove: "receipt.removed",
  up: "receipt.moved",
  down: "receipt.moved",
} as const;

function missing(): never {
  throw new RequestError("Kvittobilden eller inköpet finns inte.", 404);
}
const active = (purchaseId: string) => and(eq(images.purchaseId, purchaseId), isNotNull(images.position));

export function mountReceiptRoutes(routes: Hono<ViewerEnv>, db: PostgresJsDatabase, storage?: Storage) {
  routes.get(
    receiptPath,
    describe({ id: "listReceiptImages", summary: "A Stock purchase's receipt images", response: imagesSchema }),
    async (c) => {
      const purchaseId = recordId(c.req.param("id"));
      return c.json(
        await db
          .select({ id: images.id, size: images.size, contentType: images.contentType })
          .from(images)
          .where(active(purchaseId))
          .orderBy(images.position),
      );
    },
  );
  const unavailable = { error: "Lagring av kvittobilder är inte konfigurerad." };
  routes.get(
    `${receiptPath}/:imageId`,
    describe({ id: "getReceiptImage", summary: "A short-lived link to a receipt image", response: ticketSchema }),
    async (c) => {
      if (!storage) return c.json(unavailable, 503);
      const id = recordId(c.req.param("imageId"));
      const [row] = await db
        .select()
        .from(images)
        .where(and(active(recordId(c.req.param("id"))), eq(images.id, id)));
      if (!row) missing();
      return c.json({ id, url: storage.presign(row.objectKey, { expiresIn: 120 }) });
    },
  );
  routes.post(
    `${receiptPath}/upload`,
    describe({
      id: "startReceiptUpload",
      summary: "A short-lived link to upload a receipt image to",
      body: uploadSchema,
      response: ticketSchema,
      status: 201,
    }),
    async (c) => {
      if (!storage) return c.json(unavailable, 503);
      const purchaseId = recordId(c.req.param("id"));
      const uploadedBy = c.get("viewer").accountId;
      if (!uploadedBy) return c.json({ error: "Konto saknas." }, 403);
      const input = readInput(uploadSchema, await readJson(c));
      const [purchase] = await db.select().from(purchaseReceipts).where(eq(purchaseReceipts.recordId, purchaseId));
      if (!purchase) missing();
      if (input.replaces) {
        const [target] = await db
          .select()
          .from(images)
          .where(and(active(purchaseId), eq(images.id, input.replaces)));
        if (!target) missing();
      }
      const id = crypto.randomUUID();
      await db.insert(images).values({ ...input, id, purchaseId, uploadedBy, objectKey: "receipts/" + crypto.randomUUID() });
      return c.json({ id, url: storage.presign(stagingKey(id), { method: "PUT", expiresIn: 300 }) }, 201);
    },
  );
  routes.post(
    receiptPath,
    describe({
      id: "changeReceiptImage",
      summary: "Finish an upload, or move or remove an image",
      body: imageActionSchema,
      response: imageActionResultSchema,
    }),
    async (c) => {
      const purchaseId = recordId(c.req.param("id"));
      const { id, action } = readInput(imageActionSchema, await readJson(c));
      const accountId = c.get("viewer").accountId;
      const pending = and(
        eq(images.purchaseId, purchaseId),
        eq(images.id, id),
        isNull(images.uploadedAt),
        eq(images.objectDeleted, false),
        accountId ? eq(images.uploadedBy, accountId) : sql`false`,
        gt(images.createdAt, sql`clock_timestamp() - interval '15 minutes'`),
      );
      async function verified() {
        if (action !== "finish" || !storage) return;
        const [upload] = await db.select().from(images).where(pending);
        if (!upload) missing();
        return verifyUpload(storage, upload);
      }
      const bytes = await verified();
      // Serialize order changes on this purchase only. Recheck the ticket after decoding.
      await db.transaction(async (tx) => {
        const [purchase] = await tx.select().from(purchaseReceipts).where(eq(purchaseReceipts.recordId, purchaseId)).for("update");
        if (!purchase) missing();
        const rows = await tx.select().from(images).where(active(purchaseId)).orderBy(images.position);
        const setPosition = (key: string, position: number | null) => tx.update(images).set({ position }).where(eq(images.id, key));
        if (action === "finish") {
          if (!storage || !bytes) missing();
          const [upload] = await tx.select().from(images).where(pending).for("update");
          if (!upload) missing();
          const old = rows.find((row) => row.id === upload.replaces);
          if (upload.replaces && !old) missing();
          await storeVerified(storage, upload, bytes);
          if (old) await setPosition(old.id, null);
          await tx
            .update(images)
            .set({ position: old?.position ?? (rows.at(-1)?.position ?? 0) + 1, uploadedAt: sql`clock_timestamp()` })
            .where(eq(images.id, id));
          return;
        }
        const index = rows.findIndex((row) => row.id === id);
        const row = rows[index];
        if (!row) missing();
        if (action === "remove") return void (await setPosition(id, null));
        const neighbor = rows[index + (action === "up" ? -1 : 1)];
        if (neighbor) {
          await setPosition(id, neighbor.position);
          await setPosition(neighbor.id, row.position);
        }
      });
      log.info(receiptEvents[action], { imageId: id, purchaseId, actorId: accountId });
      return c.json({ ok: true });
    },
  );
}
