import type { Storage } from "@chalmers-choir/storage";
import { maxPhotoBytes, maxPhotoEdge, photoPath } from "@klokkylen/contracts/catalogue";
import { and, eq, gt, inArray, isNull, isNotNull, lte, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { productImages as photos, products } from "../db/schema";
import { visibleFridgeDrink } from "../fridge/visibility";
import { RequestError } from "../http-input";
import { imageResponse, validateImage } from "../images";
import type { InventoryTransaction } from "../inventory/transaction";

const retention = sql`now() + interval '90 days'`;

export async function preparePhoto(db: PostgresJsDatabase, objects: Storage | undefined, uploadedBy: string | null, photo?: string) {
  if (!photo) return;
  if (!objects || !uploadedBy) throw new RequestError("Det går inte att lagra produktbilder just nu.");
  return stagePhoto(db, objects, uploadedBy, photo);
}

export async function stagePhoto(db: PostgresJsDatabase, objects: Storage, uploadedBy: string | null, photo: string) {
  const contentType = photo.slice(5, photo.indexOf(";"));
  const bytes = new Uint8Array(Buffer.from(photo.slice(photo.indexOf(",") + 1), "base64"));
  await validateImage(
    bytes,
    contentType,
    { maxBytes: maxPhotoBytes, maxPixels: maxPhotoEdge ** 2, maxEdge: maxPhotoEdge },
    new RequestError("Ogiltig produktbild."),
  );
  const [pending] = await db.insert(photos).values({ uploadedBy, contentType, size: bytes.length }).returning();
  if (!pending?.objectKey) throw Error("Missing upload intent");
  const key = pending.objectKey;
  // Keep the durable intent locked during I/O, outside the inventory transaction.
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(photos).where(pendingPhoto(pending.id)).for("update");
    if (!row) throw Error("Photo upload expired");
    await objects.write(key, bytes, contentType);
    const stat = await objects.stat(key);
    if (stat.type !== contentType || stat.size !== bytes.length || !Buffer.from(bytes).equals(await objects.read(key)))
      throw Error("Photo verification failed");
  });
  return pending.id;
}

function pendingPhoto(id: string) {
  return and(eq(photos.id, id), isNull(photos.productId), gt(photos.deleteAfter, sql`clock_timestamp()`));
}

export async function retirePhoto(tx: InventoryTransaction, productId: string) {
  await tx.update(photos).set({ productId: null, deleteAfter: retention }).where(eq(photos.productId, productId));
}

export async function attachPhoto(tx: InventoryTransaction, productId: string, id: string) {
  const [attached] = await tx.update(photos).set({ productId, deleteAfter: null }).where(pendingPhoto(id)).returning({ id: photos.id });
  if (!attached) throw Error("Photo upload expired");
  await tx
    .update(products)
    .set({ imageUrl: photoPath + productId + "/image/" + id })
    .where(eq(products.id, productId));
}

export async function readPhoto(
  db: PostgresJsDatabase,
  objects: Storage | undefined,
  productId: string,
  id: string,
  admin: boolean,
  ifNoneMatch?: string,
) {
  const [photo] = await db
    .select({ key: photos.objectKey, contentType: photos.contentType })
    .from(products)
    .innerJoin(photos, eq(photos.productId, products.id))
    .where(and(eq(products.id, productId), eq(photos.id, id), isNull(products.removedAt), admin ? undefined : visibleFridgeDrink));
  if (!photo?.key || !objects) throw new RequestError("Bilden finns inte.", 404);
  // The verified upload has a new ID on every replacement. Always resolve the current attachment
  // and visibility above, even on a conditional request, before using its immutable validator.
  const etag = '"' + id + '"';
  const headers = { ETag: etag, "Cache-Control": "private, no-cache, must-revalidate", Vary: "Cookie" };
  if (ifNoneMatch?.split(",").some((tag) => tag.trim() === "*" || tag.trim().replace(/^W\//, "") === etag)) {
    return new Response(null, { status: 304, headers });
  }
  const response = imageResponse(await objects.read(photo.key), photo.contentType);
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

export function photoMaintenance(db: PostgresJsDatabase, objects: Storage) {
  let cursor: string | undefined;
  return {
    async check() {
      const sample = await db
        .select()
        .from(photos)
        .where(and(isNotNull(photos.productId), cursor ? gt(photos.id, cursor) : undefined))
        .orderBy(photos.id)
        .limit(5);
      cursor = sample.length === 5 ? sample.at(-1)?.id : undefined;
      for (const row of sample) if (row.objectKey) await objects.stat(row.objectKey);
    },
    async cleanup() {
      let deleted = 0,
        failed = 0;
      // Physical deletion clears the FK. Give those files the same recovery window as explicit removals.
      await db
        .update(photos)
        .set({ deleteAfter: retention })
        .where(
          inArray(
            photos.id,
            db
              .select({ id: photos.id })
              .from(photos)
              .where(and(isNull(photos.productId), isNull(photos.deleteAfter)))
              .limit(1000)
              .for("update", { skipLocked: true }),
          ),
        );
      for (let batch = 0; batch < 40; batch++) {
        const due = await db.transaction(async (tx) => {
          const rows = await tx
            .select()
            .from(photos)
            .where(and(isNull(photos.productId), lte(photos.deleteAfter, sql`now()`)))
            .orderBy(photos.deleteAfter)
            .limit(25)
            .for("update", { skipLocked: true });
          for (const row of rows) {
            try {
              if (!row.objectKey) throw Error("Missing product object key");
              await objects.delete(row.objectKey);
            } catch {
              await tx
                .update(photos)
                .set({ deleteAfter: sql`now()+interval '1 hour'` })
                .where(eq(photos.id, row.id));
              failed++;
              continue;
            }
            await tx.delete(photos).where(eq(photos.id, row.id));
            deleted++;
          }
          return rows.length;
        });
        if (due < 25) break;
      }
      return { deleted, failed };
    },
  };
}
