import {
  imageActionResultSchema,
  imageActionSchema,
  imagesSchema,
  formats,
  maxReceiptBytes,
  uploadQuerySchema,
} from "@klokkylen/contracts/receipt-images";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Hono } from "hono";
import type { ViewerEnv } from "../auth/viewer";
import { purchaseReceipts, receiptImages as images } from "../db/schema";
import { readInput, readJson, recordId, RequestError } from "../http-input";
import { log } from "../log";
import { operation as describe } from "../openapi";
import type { ReceiptFiles } from "./receipt-storage";

const receiptPath = "/:id/images";
const receiptEvents = {
  remove: "receipt.removed",
  up: "receipt.moved",
  down: "receipt.moved",
} as const;

function missing(): never {
  throw new RequestError("Kvittobilden eller inköpet finns inte.", 404);
}
const active = (purchaseId: string) => and(eq(images.purchaseId, purchaseId), isNotNull(images.position));

export function mountReceiptRoutes(routes: Hono<ViewerEnv>, db: PostgresJsDatabase, storage?: ReceiptFiles) {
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
    describe({ id: "getReceiptImage", summary: "Read an active receipt image", response: "image" }),
    async (c) => {
      if (!storage) return c.json(unavailable, 503);
      const id = recordId(c.req.param("imageId"));
      const [row] = await db
        .select()
        .from(images)
        .where(and(active(recordId(c.req.param("id"))), eq(images.id, id)));
      if (!row) missing();
      return new Response(new Uint8Array(await storage.read(row)), {
        headers: { "Content-Type": row.contentType, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" },
      });
    },
  );
  routes.put(
    `${receiptPath}/:imageId`,
    describe({ id: "putReceiptImage", summary: "Attach a compressed receipt once", query: uploadQuerySchema, body: "image", status: 204 }),
    async (c) => {
      if (!storage) return c.json(unavailable, 503);
      const uploadedBy = c.get("viewer").accountId;
      if (!uploadedBy) return c.json({ error: "Konto saknas." }, 403);
      const purchaseId = recordId(c.req.param("id"));
      const id = recordId(c.req.param("imageId"));
      const { replaces } = readInput(uploadQuerySchema, c.req.query());
      const contentType = formats.find((type) => type === c.req.header("content-type"));
      const invalid = new RequestError("Ogiltig kvittobild.");
      if (!contentType || c.req.header("content-encoding")) throw invalid;
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (!bytes.length || bytes.length > maxReceiptBytes) throw invalid;
      try {
        const image = new Bun.Image(bytes, { maxPixels: 32000000 });
        if ("image/" + (await image.metadata()).format !== contentType) throw invalid;
        await image.resize(1, 1).png().bytes();
      } catch {
        throw invalid;
      }
      const [purchase] = await db.select().from(purchaseReceipts).where(eq(purchaseReceipts.recordId, purchaseId));
      if (!purchase) missing();
      const [existing] = await db.select().from(images).where(eq(images.id, id));
      if (existing) {
        if (
          existing.fileId &&
          existing.purchaseId === purchaseId &&
          existing.uploadedBy === uploadedBy &&
          existing.replaces === (replaces ?? null) &&
          existing.contentType === contentType &&
          Buffer.from(await storage.read(existing)).equals(bytes)
        )
          return c.body(null, 204);
        throw new RequestError("Bilden finns redan.", 409);
      }
      await storage.save(bytes, contentType, async (tx, fileId) => {
        const rows = await lockedImages(tx, purchaseId);
        const old = rows.find((row) => row.id === replaces);
        if (replaces && !old) missing();
        if (old) await storage.remove(tx, old);
        const [saved] = await tx
          .insert(images)
          .values({
            id,
            fileId,
            purchaseId,
            uploadedBy,
            contentType,
            size: bytes.length,
            replaces,
            position: old?.position ?? (rows.at(-1)?.position ?? 0) + 1,
            uploadedAt: sql`now()`,
            stagingDeleted: true,
          })
          .onConflictDoNothing({ target: images.id })
          .returning({ id: images.id });
        if (!saved) throw new RequestError("Bilden finns redan.", 409);
      });
      log.info("receipt.saved", { imageId: id, purchaseId, actorId: uploadedBy });
      return c.body(null, 204);
    },
  );
  routes.post(
    receiptPath,
    describe({ id: "changeReceiptImage", summary: "Move or remove an image", body: imageActionSchema, response: imageActionResultSchema }),
    async (c) => {
      const purchaseId = recordId(c.req.param("id"));
      const { id, action } = readInput(imageActionSchema, await readJson(c));
      if (!storage) return c.json(unavailable, 503);
      await db.transaction(async (tx) => {
        const rows = await lockedImages(tx, purchaseId);
        const index = rows.findIndex((row) => row.id === id);
        const row = rows[index];
        if (!row) missing();
        if (action === "remove") return storage.remove(tx, row);
        const neighbor = rows[index + (action === "up" ? -1 : 1)];
        if (neighbor) {
          await tx.update(images).set({ position: neighbor.position }).where(eq(images.id, id));
          await tx.update(images).set({ position: row.position }).where(eq(images.id, neighbor.id));
        }
      });
      log.info(receiptEvents[action], { imageId: id, purchaseId, actorId: c.get("viewer").accountId });
      return c.json({ ok: true });
    },
  );
}

async function lockedImages(tx: Parameters<ReceiptFiles["remove"]>[0], purchaseId: string) {
  const [purchase] = await tx.select().from(purchaseReceipts).where(eq(purchaseReceipts.recordId, purchaseId)).for("update");
  if (!purchase) missing();
  return tx.select().from(images).where(active(purchaseId)).orderBy(images.position);
}
