import type { Storage } from "@chalmers-choir/storage";
import { and, ilike } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { products } from "../db/schema";
import { withInventoryTransaction } from "../inventory/transaction";
import { logCatalogueChange } from "./changes";
import { importPhoto } from "./import-photo";
import { attachPhoto, stagePhoto } from "./photos";
import { catalogueSnapshot, listedProduct } from "./queries";

export function externalPhotos(db: PostgresJsDatabase) {
  return db
    .select({ id: products.id, url: products.imageUrl })
    .from(products)
    .where(and(listedProduct, ilike(products.imageUrl, "https://%")))
    .orderBy(products.id);
}

// Only the current URL is a checkpoint. A rerun skips successful copies, even after a lost commit response.
export async function migratePhotos(db: PostgresJsDatabase, bucket: Storage, download = importPhoto) {
  const failed: string[] = [];
  let copied = 0,
    skipped = 0;
  for (const { id, url } of await externalPhotos(db)) {
    if (!url) continue;
    try {
      const photoId = await stagePhoto(db, bucket, null, await download(url));
      const saved = await withInventoryTransaction(db, async (tx) => {
        const before = await catalogueSnapshot(tx, id);
        if (!before || before.removedAt || before.imageUrl !== url) return false;
        await attachPhoto(tx, id, photoId);
        await logCatalogueChange(tx, id, "edit", null, before);
        return true;
      });
      if (saved) copied++;
      else skipped++;
    } catch {
      // Source URLs can contain access tokens. Report only the product ID.
      failed.push(id);
    }
  }
  return { copied, skipped, failed };
}
