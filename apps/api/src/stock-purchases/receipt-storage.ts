import { storage, StorageError, type Storage } from "@chalmers-choir/storage";
export type { Storage } from "@chalmers-choir/storage";
import { and, isNotNull, isNull, lt, or, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { receiptImages as images } from "../db/schema";
import { RequestError } from "../http-input";
import { log } from "../log";

export function receiptStorage(env: NodeJS.ProcessEnv) {
  if (!["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].some((name) => env[name] !== undefined))
    return undefined;
  const client = storage(env);
  const prefix = env.ENVIRONMENT === "production" ? "" : env.ENVIRONMENT === "staging" ? "staging-" : "dev-";
  // storage() validates the URL and uses its origin, including normalization of the default HTTPS port.
  const endpoint = new URL(env.S3_ENDPOINT!).origin;
  const fixture =
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(env.S3_ENDPOINT ?? "") && !["production", "staging"].includes(env.ENVIRONMENT ?? "");
  if (!fixture) {
    const internalDev = env.ENVIRONMENT === "development" && env.S3_ENDPOINT === "http://csk-dev-garage:3900";
    if (!internalDev && endpoint !== "https://" + prefix + "s3.chalmerssangkor.se")
      throw Error("Unexpected receipt storage binding: S3_ENDPOINT");
    if (env.S3_BUCKET !== "klokkylen") throw Error("Unexpected receipt storage binding: S3_BUCKET");
    if (env.S3_REGION !== "garage") throw Error("Unexpected receipt storage binding: S3_REGION");
  }
  return client;
}

export function receiptStatus(env: NodeJS.ProcessEnv) {
  const missing = ["S3_ENDPOINT", "S3_BUCKET", "S3_REGION", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].filter((name) => !env[name]);
  return missing.length ? "✗ Receipt images missing " + missing.join(", ") : "✓ Receipt images";
}

type ImageRow = typeof images.$inferSelect;
export const stagingKey = (id: string) => "pending/" + id;

// Never publish the PUT target. Even a replay before expiry cannot change the verified image.
export async function verifyUpload(storage: Storage, image: ImageRow) {
  const invalid = new RequestError("Ogiltig kvittobild.");
  const key = stagingKey(image.id);
  const info = await storage.stat(key).catch((error) => {
    if (error instanceof StorageError && error.kind === "missing") throw invalid;
    throw error;
  });
  if (info.size !== image.size || info.type !== image.contentType) throw invalid;
  const bytes = new Uint8Array(await storage.read(key));
  if (bytes.length !== image.size) throw invalid;
  try {
    const decoded = new Bun.Image(bytes, { maxPixels: 32000000 });
    if ("image/" + (await decoded.metadata()).format !== image.contentType) throw invalid;
    await decoded.resize(1, 1).png().bytes();
  } catch {
    throw invalid;
  }
  return bytes;
}

export async function storeVerified(storage: Storage, image: ImageRow, bytes: Uint8Array<ArrayBuffer>) {
  try {
    await storage.stat(image.objectKey);
  } catch (error) {
    if (!(error instanceof StorageError && error.kind === "missing")) throw error;
    await storage.write(image.objectKey, bytes, image.contentType);
  }
  if ((await storage.stat(image.objectKey)).type !== image.contentType || !Buffer.from(await storage.read(image.objectKey)).equals(bytes))
    throw Error("Receipt verification failed");
}

/** Compares the receipt images that purchases show with the files in storage. Reads only. */
export async function findMissingReceipts(db: PostgresJsDatabase, storage: Pick<Storage, "list">) {
  // Rows first: a file is stored before its row becomes active.
  const active = await db
    .select({ purchaseId: images.purchaseId, objectKey: images.objectKey })
    .from(images)
    .where(and(isNotNull(images.purchaseId), isNotNull(images.position)));
  const stored = new Set<string>();
  let continuationToken: string | undefined;
  do {
    const page = await storage.list("receipts/", 1000, continuationToken);
    for (const key of page.keys) stored.add(key);
    continuationToken = page.next;
  } while (continuationToken);
  return { count: active.length, missing: active.filter((image) => !stored.has(image.objectKey)) };
}

// A row is committed before upload. Failed deletes leave the corresponding flag clear for retry.
// Allow time for in-flight PUTs after the five-minute signature has expired.
export async function cleanReceipts(db: PostgresJsDatabase, storage: Storage) {
  const cutoff = new Date(Date.now() - 30 * 60000);
  const due = await db
    .select()
    .from(images)
    .where(
      or(
        and(eq(images.stagingDeleted, false), lt(images.createdAt, cutoff)),
        and(
          eq(images.objectDeleted, false),
          or(
            isNull(images.purchaseId),
            and(isNull(images.position), lt(images.createdAt, cutoff)),
            and(isNull(images.position), isNotNull(images.uploadedAt)),
          ),
        ),
      ),
    );
  if (!due.length) return;
  const started = performance.now();
  let failures = 0;
  for (const candidate of due) {
    try {
      await db.transaction(async (tx) => {
        const [row] = await tx.select().from(images).where(eq(images.id, candidate.id)).for("update");
        if (!row) return;
        if (!row.objectDeleted && (!row.purchaseId || row.position === null) && row.createdAt < cutoff) {
          if (row.uploadedAt && !row.retiredAt) await tx.update(images).set({ retiredAt: new Date() }).where(eq(images.id, row.id));
          else if (!row.uploadedAt || (row.retiredAt && row.retiredAt.getTime() < Date.now() - 90 * 86400000)) {
            await storage.delete(row.objectKey);
            await tx.update(images).set({ objectDeleted: true }).where(eq(images.id, row.id));
          }
        }
        if (!row.stagingDeleted && row.createdAt < cutoff) {
          await storage.delete(stagingKey(row.id));
          await tx.update(images).set({ stagingDeleted: true }).where(eq(images.id, row.id));
        }
      });
    } catch (error) {
      failures++;
      log.error("receipt.cleanup_failed", { imageId: candidate.id, err: error });
    }
  }
  const durationMs = Math.round(performance.now() - started);
  log.info("job.completed", { job: "receipt_cleanup", durationMs, images: due.length - failures, failures });
}
