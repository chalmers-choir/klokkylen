import type { Storage } from "@chalmers-choir/storage";
import { fileStorage } from "@chalmers-choir/storage/files";
import { and, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { receiptAttachments as images } from "../db/schema";
import { log } from "../log";

type Image = typeof images.$inferSelect;
export type ReceiptFiles = ReturnType<typeof receiptFiles>;

const detachedReceiptBatchSize = 25;
const maxDetachedReceiptsPerRun = 1000;

export function receiptFiles(db: PostgresJsDatabase, objects: Storage) {
  const files = fileStorage(db, objects, { retentionDays: 90 });
  async function remove(tx: Parameters<typeof files.retire>[0], row: Image) {
    await tx
      .update(images)
      .set({ position: null, fileId: null, retiredAt: sql`now()` })
      .where(eq(images.id, row.id));
    if (row.fileId) await files.retire(tx, row.fileId);
  }
  return {
    save: files.save,
    check: files.check,
    diagnostics: files.diagnostics,
    remove,
    async read(row: Image) {
      if (row.fileId) return files.read(row.fileId);
      throw Error("Missing receipt reference");
    },
    async cleanup() {
      // Physical purchase deletion clears the FK. A void keeps the purchase and its evidence.
      const [run] = await db.execute<{ cutoff: string }>(sql`select now()::text as cutoff`);
      if (!run) throw Error("Missing cleanup cutoff");
      let detached = 0;
      for (let batches = 0; batches < maxDetachedReceiptsPerRun / detachedReceiptBatchSize; batches++) {
        const count = await db.transaction(async (tx) => {
          const batch = await tx
            .select()
            .from(images)
            .where(and(isNull(images.purchaseId), isNotNull(images.fileId), lte(images.uploadedAt, sql`${run.cutoff}::timestamptz`)))
            .limit(detachedReceiptBatchSize)
            .for("update", { skipLocked: true });
          for (const row of batch) await remove(tx, row);
          return batch.length;
        });
        detached += count;
        if (count < detachedReceiptBatchSize) break;
      }
      const result = await files.cleanup();
      if (result.failed) log.error("receipt.cleanup_failed", result);
      return { detached, ...result };
    },
  };
}

export async function findMissingReceipts(db: PostgresJsDatabase, storage: Pick<Storage, "list">) {
  const active = await db
    .select({ purchaseId: images.purchaseId, objectKey: sql<string>`'files/' || ${images.fileId}` })
    .from(images)
    .where(and(isNotNull(images.purchaseId), isNotNull(images.position)));
  const stored = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await storage.list("files/", 1000, cursor);
    for (const key of page.keys) stored.add(key);
    cursor = page.next;
  } while (cursor);
  return { count: active.length, missing: active.filter((row) => !stored.has(row.objectKey)) };
}
