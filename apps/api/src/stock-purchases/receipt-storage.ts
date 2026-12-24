import { and, isNotNull, isNull, lt, or, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { receiptImages as images } from "../db/schema";
import { RequestError } from "../http-input";
import { log } from "../log";

export function receiptStorage(env: NodeJS.ProcessEnv) {
  const {
    S3_ENDPOINT: endpoint,
    S3_BUCKET: bucket,
    S3_REGION: region,
    S3_ACCESS_KEY_ID: accessKeyId,
    S3_SECRET_ACCESS_KEY: secretAccessKey,
  } = env;
  if (!endpoint || !bucket || !region || !accessKeyId || !secretAccessKey) return undefined;
  if (!["http:", "https:"].includes(URL.parse(endpoint)?.protocol ?? "")) throw new Error("Invalid S3_ENDPOINT");
  return new Bun.S3Client({ endpoint, bucket, region, accessKeyId, secretAccessKey, virtualHostedStyle: false });
}

export function receiptStatus(env: NodeJS.ProcessEnv) {
  const missing = ["S3_ENDPOINT", "S3_BUCKET", "S3_REGION", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].filter((name) => !env[name]);
  return missing.length ? "✗ Receipt images missing " + missing.join(", ") : "✓ Receipt images";
}

export type Storage = Pick<Bun.S3Client, "presign" | "delete">;
type ImageRow = typeof images.$inferSelect;
export const stagingKey = (id: string) => "pending/" + id;

// Never publish the PUT target. Even a replay before expiry cannot change the verified image.
export async function verifyUpload(storage: Storage, image: ImageRow) {
  const invalid = new RequestError("Ogiltig kvittobild.");
  const response = await fetch(storage.presign(stagingKey(image.id), { expiresIn: 60 }), {
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  // The object is missing when the member never uploaded it. Any other error is the storage's.
  if (!response.ok && response.status !== 404) {
    await response.body?.cancel();
    throw new Error(`Receipt storage answered ${response.status}`);
  }
  if (
    !response.ok ||
    Number(response.headers.get("content-length")) !== image.size ||
    response.headers.get("content-type") !== image.contentType ||
    response.headers.has("content-encoding")
  ) {
    await response.body?.cancel();
    throw invalid;
  }
  const bytes = await response.bytes();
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
  const response = await fetch(storage.presign(image.objectKey, { method: "PUT", expiresIn: 60 }), {
    method: "PUT",
    headers: { "Content-Type": image.contentType, "Cache-Control": "private, no-store" },
    body: bytes,
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`Receipt storage answered ${response.status}`);
}

/** Compares the receipt images that purchases show with the files in storage. Reads only. */
export async function findMissingReceipts(db: PostgresJsDatabase, storage: Pick<Bun.S3Client, "list">) {
  // Rows first: a file is stored before its row becomes active.
  const active = await db
    .select({ purchaseId: images.purchaseId, objectKey: images.objectKey })
    .from(images)
    .where(and(isNotNull(images.purchaseId), isNotNull(images.position)));
  const stored = new Set<string>();
  let continuationToken: string | undefined;
  do {
    const page = await storage.list({ prefix: "receipts/", continuationToken });
    for (const { key } of page.contents ?? []) stored.add(key);
    continuationToken = page.isTruncated ? page.nextContinuationToken : undefined;
  } while (continuationToken);
  return { count: active.length, missing: active.filter((image) => !stored.has(image.objectKey)) };
}

// A row is committed before signing. Failed deletes leave the corresponding flag clear for retry.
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
  for (const row of due) {
    try {
      if (!row.objectDeleted && (!row.purchaseId || row.position === null)) {
        await storage.delete(row.objectKey);
        await db.update(images).set({ objectDeleted: true }).where(eq(images.id, row.id));
      }
      if (!row.stagingDeleted && row.createdAt < cutoff) {
        await storage.delete(stagingKey(row.id));
        await db.update(images).set({ stagingDeleted: true }).where(eq(images.id, row.id));
      }
    } catch (error) {
      failures++;
      log.error("receipt.cleanup_failed", { imageId: row.id, err: error });
    }
  }
  const durationMs = Math.round(performance.now() - started);
  log.info("job.completed", { job: "receipt_cleanup", durationMs, images: due.length - failures, failures });
}
