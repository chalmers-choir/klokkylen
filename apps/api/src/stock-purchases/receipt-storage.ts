import type { Storage } from "@chalmers-choir/storage";
import { fileStorage } from "@chalmers-choir/storage/files";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { receiptImages as images } from "../db/schema";
import { log } from "../log";

type Image = typeof images.$inferSelect;
type Transaction = Parameters<ReturnType<typeof fileStorage>["retire"]>[0];
export type ReceiptFiles = ReturnType<typeof receiptFiles>;

export function receiptFiles(db: PostgresJsDatabase, objects: Storage) {
  const files = fileStorage(db, objects, { retentionDays: 90 });
  async function remove(tx: Transaction, row: Image) {
    await tx
      .update(images)
      .set({ position: null, fileId: null, retiredAt: sql`now()` })
      .where(eq(images.id, row.id));
    if (row.fileId) await files.retire(tx, row.fileId);
  }
  return {
    save: files.save,
    check: files.check,
    remove,
    async read(row: Image) {
      if (row.fileId) return files.read(row.fileId);
      if (row.objectKey) return objects.read(row.objectKey);
      throw Error("Missing receipt reference");
    },
    async cleanup() {
      // Physical purchase deletion clears the FK. A void keeps the purchase and its evidence.
      await db.transaction(async (tx) => {
        const detached = await tx
          .select()
          .from(images)
          .where(and(isNull(images.purchaseId), isNotNull(images.fileId)))
          .limit(25)
          .for("update", { skipLocked: true });
        for (const row of detached) await remove(tx, row);
      });
      const result = await files.cleanup();
      if (result.failed) log.error("receipt.cleanup_failed", result);
      await cleanLegacyUploads(db, objects);
    },
  };
}

// Only rows created by the old ticket API have object_key. Do not copy or rename existing evidence.
async function cleanLegacyUploads(db: PostgresJsDatabase, objects: Storage) {
  await db.update(images).set({ retiredAt: sql`now()` }).where(sql`object_key is not null and uploaded_at is not null and retired_at is null
    and not object_deleted and (purchase_id is null or position is null)`);
  const due = await db
    .select()
    .from(images)
    .where(sql`object_key is not null and created_at < now()-interval '30 minutes' and
    (not staging_deleted or (not object_deleted and (purchase_id is null or position is null)
    and (uploaded_at is null or retired_at < now()-interval '90 days')))`)
    .limit(25);
  for (const row of due) {
    try {
      if (!row.stagingDeleted) {
        await objects.delete("pending/" + row.id);
        await db.update(images).set({ stagingDeleted: true }).where(eq(images.id, row.id));
      } else if (row.objectKey) {
        await objects.delete(row.objectKey);
        await db.update(images).set({ objectDeleted: true }).where(eq(images.id, row.id));
      }
    } catch (error) {
      log.error("receipt.cleanup_failed", { imageId: row.id, err: error });
    }
  }
}

export async function findMissingReceipts(db: PostgresJsDatabase, storage: Pick<Storage, "list">) {
  const active = await db
    .select({ purchaseId: images.purchaseId, objectKey: sql<string>`coalesce(${images.objectKey}, 'files/' || ${images.fileId})` })
    .from(images)
    .where(and(isNotNull(images.purchaseId), isNotNull(images.position)));
  const stored = new Set<string>();
  for (const prefix of ["receipts/", "files/"]) {
    let cursor: string | undefined;
    do {
      const page = await storage.list(prefix, 1000, cursor);
      for (const key of page.keys) stored.add(key);
      cursor = page.next;
    } while (cursor);
  }
  return { count: active.length, missing: active.filter((row) => !stored.has(row.objectKey)) };
}
