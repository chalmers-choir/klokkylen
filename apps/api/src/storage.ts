import type { ApplicationRuntime } from "@chalmers-choir/runtime";
import { applicationStorage, type Storage } from "@chalmers-choir/storage";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { photoMaintenance } from "./catalogue/photos";
import { log } from "./log";
import { receiptFiles } from "./stock-purchases/receipt-storage";

export function receiptStorage(runtime: ApplicationRuntime, env: NodeJS.ProcessEnv) {
  return applicationStorage("klokkylen", env, { runtime, local: "optional" });
}

export function receiptStatus(objects: ReturnType<typeof receiptStorage>) {
  return objects ? "✓ Receipt images" : "✗ Receipt images not configured";
}

export function imageStorage(db: PostgresJsDatabase, objects: Storage) {
  const receipts = receiptFiles(db, objects);
  const photos = photoMaintenance(db, objects);
  return {
    receipts,
    diagnostics: receipts.diagnostics,
    async check() {
      await receipts.check();
      await photos.check();
    },
    async cleanup() {
      const result = await receipts.cleanup();
      const product = await photos.cleanup();
      if (product.failed) log.error("product.cleanup_failed", product);
      return { detached: result.detached, deleted: result.deleted + product.deleted, failed: result.failed + product.failed };
    },
  };
}
