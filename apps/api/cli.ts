import { type Command, maintenance, targetLabel } from "@chalmers-choir/maintenance";
import { SQL } from "bun";
import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { pruneExpiredSessions } from "./src/auth/sessions";
import { externalPhotos, migratePhotos } from "./src/catalogue/migrate-photos";
import { openDatabase } from "./src/db/connection";
import { defaultPort, readRuntime } from "./src/runtime";
import { findMissingReceipts } from "./src/stock-purchases/receipt-storage";
import { imageStorage, receiptStorage, receiptStatus } from "./src/storage";

const { env } = process;

async function health() {
  const { runtime } = readRuntime(env);
  const response = await fetch(`http://127.0.0.1:${runtime.port ?? defaultPort}/api/health`, {
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (response.status !== 200) throw new Error();
  console.log("API health endpoint returned HTTP 200.");
}

async function database() {
  const url = env.DATABASE_URL;
  if (!url) throw new Error();
  const db = new SQL(url, { max: 1, connectionTimeout: 5 });
  try {
    await db`select 1 from klokkylen.accounts, klokkylen.catalogue_changes limit 0`;
    console.log("klokkylen.accounts and klokkylen.catalogue_changes are readable. Migration history was not checked.");
  } finally {
    await db.close();
  }
}

async function withImageStorage<T>(action: (db: PostgresJsDatabase, bucket: NonNullable<ReturnType<typeof receiptStorage>>) => Promise<T>) {
  const { runtime } = readRuntime(env);
  const bucket = receiptStorage(runtime, env);
  if (!bucket) {
    console.log(receiptStatus(bucket));
    throw new Error();
  }
  const client = openDatabase(env);
  if (!client) throw new Error();
  try {
    return await action(drizzle({ client }), bucket);
  } finally {
    await client.end();
  }
}

async function storage() {
  return withImageStorage(async (db, bucket) => {
    const { count, missing } = await findMissingReceipts(db, bucket);
    const photos = await db.execute<{ product_id: string; object_key: string }>(
      sql`select product_id,object_key from klokkylen.product_images where product_id is not null`,
    );
    const missingPhotos = [];
    for (const photo of photos) {
      try {
        await bucket.stat(photo.object_key);
      } catch {
        missingPhotos.push(photo.product_id);
      }
    }
    console.log(
      [
        "File storage answers. Uploading was not checked.",
        `Receipt images: ${count}. Missing from storage: ${missing.length}.`,
        `Product photos: ${photos.length}. Unavailable: ${missingPhotos.length}.`,
        ...missingPhotos.map((id) => `  product ${id}`),
        ...missing.map(({ purchaseId, objectKey }) => `  purchase ${purchaseId}: ${objectKey}`),
      ].join("\n"),
    );
    if (missing.length || missingPhotos.length) throw new Error();
  });
}

async function previewPhotoMigration() {
  return withImageStorage(async (db) => {
    const rows = await externalPhotos(db);
    console.log(`External product photos: ${rows.length}.`);
    for (const row of rows) console.log(`  product ${row.id}`);
  });
}

async function migrateProductPhotos() {
  return withImageStorage(async (db, bucket) => {
    const { copied, skipped, failed } = await migratePhotos(db, bucket);
    console.log(`Copied: ${copied}. Changed or removed: ${skipped}. Failed: ${failed.length}.`);
    for (const id of failed) console.log(`  failed product ${id}`);
    return failed.length ? 1 : 0;
  });
}

async function cleanupStorage() {
  return withImageStorage(async (db, bucket) => {
    const { detached, deleted, failed } = await imageStorage(db, bucket).cleanup();
    console.log(`Detached receipts: ${detached}. Deleted files: ${deleted}. Failed deletes: ${failed}.`);
    return failed ? 1 : 0;
  });
}

async function cleanupAuth() {
  const client = openDatabase(env);
  if (!client) throw new Error();
  try {
    const { sessions, logins, logouts } = await pruneExpiredSessions(drizzle({ client }));
    console.log(`Expired sessions: ${sessions}. Expired login markers: ${logins}. Expired logout markers: ${logouts}.`);
  } finally {
    await client.end();
  }
}

function migrations() {
  console.log(
    "Check the migrate service logs and exit status for this release in Portainer. " +
      "Redeploy the reviewed stack to run bun run db:migrate before startup. " +
      "Keep database owner credentials in migrate only.",
  );
}

const commands: Command[] = [
  { group: "Diagnostics", id: "health", label: "Check API health", effect: "read", run: health },
  { group: "Database", id: "db check", label: "Check table access", effect: "read", run: database },
  { group: "Database", id: "db migration-help", label: "Show migration instructions", effect: "read", run: migrations },
  {
    group: "Storage",
    id: "storage check",
    label: "Check file storage and find missing receipts and product photos",
    effect: "read",
    run: storage,
  },
  {
    group: "Storage",
    id: "storage cleanup",
    label: "Retire detached receipts and clean up due files",
    effect: "write",
    change: "Retire detached receipts and delete files whose retention period has elapsed",
    run: cleanupStorage,
  },
  {
    group: "Storage",
    id: "storage external-photos",
    label: "List product photos still hosted externally",
    effect: "read",
    run: previewPhotoMigration,
  },
  {
    group: "Storage",
    id: "storage migrate-photos",
    label: "Copy external product photos to Garage",
    effect: "write",
    change: "Download external product photos and replace each unchanged link with its verified private copy",
    run: migrateProductPhotos,
  },
  {
    group: "Auth",
    id: "auth cleanup",
    label: "Remove expired sessions and replay markers",
    effect: "write",
    change: "Remove only expired sessions, consumed login markers and logout replay markers",
    run: cleanupAuth,
  },
];

const target = targetLabel(env.APP_ORIGIN, ["klokkylen.chalmerssangkor.se"], "staging-klokkylen.chalmerssangkor.se");
process.exitCode = await maintenance("Klokkylen", target, commands);
