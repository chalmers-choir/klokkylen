import { defaultLiquorSellingPriceMinor, defaultPourMl } from "@klokkylen/contracts/catalogue";
import {
  barcodeResultSchema,
  photoImportSchema,
  photoPreviewSchema,
  catalogueChangeListSchema,
  productBodySchema,
  productListSchema,
  productStatusResultSchema,
  productStatusSchema,
  productTagListSchema,
} from "@klokkylen/contracts/catalogue-wire";
import { savedIdSchema } from "@klokkylen/contracts/http-values";
import { priceEntryListSchema, priceSchema } from "@klokkylen/contracts/price-wire";
import { and, asc, desc, eq, getColumns, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import * as z from "zod";
import { auditActorName } from "../auth/audit-actor-name";
import type { ViewerEnv } from "../auth/viewer";
import { catalogueChanges, products, productBarcodes, productTags, tags, priceRecords, records, recordLines } from "../db/schema";
import { routeErrors } from "../http-errors";
import { ConflictError, RequestError, readBody, readInput, readQuery, readText, recordId } from "../http-input";
import { inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { withInventoryTransaction } from "../inventory/transaction";
import { currentBalance, savePrice } from "../ledger";
import { log } from "../log";
import { operation as describe } from "../openapi";
import { logCatalogueChange } from "./changes";
import { importPhoto } from "./import-photo";
import { readProduct } from "./input";
import { lookupBarcode } from "./open-food-facts";
import { preparePhoto, attachPhoto, retirePhoto, readPhoto } from "./photos";
import { explicitCataloguePriceNow } from "./pricing";
import { canRemoveProduct, catalogueBarcodes, catalogueSnapshot, catalogueTags, listedProduct } from "./queries";

async function assignTags(db: PostgresJsDatabase, productId: string, entries: (typeof tags.$inferInsert)[]) {
  if (!entries.length) return;
  await db.insert(tags).values(entries).onConflictDoNothing();
  await db.insert(productTags).values(entries.map(({ key }) => ({ productId, tagKey: key })));
}

const searchQuerySchema = z.object({ q: z.string().trim().optional() });

export function catalogueRoutes(db: PostgresJsDatabase | undefined, objects?: import("@chalmers-choir/storage").Storage) {
  const routes = new Hono<ViewerEnv>();
  if (!db) {
    return routes.all("*", (c) => c.json({ error: "Produktkatalogen är inte tillgänglig just nu." }, 503));
  }

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });

  routes.onError(
    routeErrors({
      failure: { error: "Det gick inte att hantera produktkatalogen. Försök igen." },
      expected: (error) => {
        const cause = error.cause ?? error;
        const constraint = cause && typeof cause === "object" && "constraint_name" in cause ? cause.constraint_name : undefined;
        if (constraint === "product_barcodes_pkey")
          return { status: 409, body: { error: "Streckkoden är redan kopplad till en annan produkt." } };
      },
    }),
  );

  routes.post(
    "/import-photo",
    describe({
      id: "importProductPhoto",
      summary: "Preview a local copy of a linked product photo",
      body: photoImportSchema,
      response: photoPreviewSchema,
    }),
    async (c) => {
      if (!objects) return c.json({ error: "Lagring av produktbilder är inte konfigurerad." }, 503);
      const { url } = await readBody(c, photoImportSchema);
      return c.json({ photo: await importPhoto(url) });
    },
  );

  routes.get(
    "/fridge/:id/image/:imageId",
    describe({ id: "getProductPhoto", summary: "Read the current photo of a visible product", response: "image", conditionalImage: true }),
    async (c) =>
      readPhoto(
        db,
        objects,
        recordId(c.req.param("id")),
        recordId(c.req.param("imageId")),
        c.get("viewer").admin,
        c.req.header("If-None-Match"),
      ),
  );

  routes.get(
    "/barcode-lookup/:barcode",
    describe({ id: "lookupBarcode", summary: "Product fields Open Food Facts suggests for a barcode", response: barcodeResultSchema }),
    async (c) => {
      const { barcode } = readInput(z.object({ barcode: z.string().regex(/^\d{8,14}$/) }), c.req.param());
      try {
        return c.json({ product: await lookupBarcode(barcode) });
      } catch (error) {
        log.warn("barcode_lookup.failed", { err: error });
        return c.json({ error: "Open Food Facts svarar inte just nu." }, 502);
      }
    },
  );

  routes.get("/tags", describe({ id: "listProductTags", summary: "Every product tag", response: productTagListSchema }), async (c) => {
    const entries = await db.select({ name: tags.name }).from(tags).orderBy(asc(tags.key));
    return c.json(entries.map(({ name }) => name));
  });

  routes.get(
    "/",
    describe({
      id: "listProducts",
      summary: "The product catalogue, optionally searched",
      query: searchQuerySchema,
      response: productListSchema,
    }),
    async (c) => {
      const { q: search } = readQuery(c, searchQuerySchema);
      const query = search ? readText(search, "Sökningen", 160) : "";
      const matchingBarcode = db
        .select({ productId: productBarcodes.productId })
        .from(productBarcodes)
        .where(eq(productBarcodes.barcode, query));
      const { defaultPurchasePriceMinor, removedAt: _removedAt, ...productColumns } = getColumns(products);
      const result = await db
        .select({
          catalogueDay: sql<string>`(statement_timestamp() at time zone 'Europe/Oslo')::date::text`,
          ...productColumns,
          purchasePriceMinor: defaultPurchasePriceMinor,
          pourMl: sql<number | null>`case when ${products.kind} = 'liquor' then coalesce(${products.pourMl}, ${defaultPourMl}) end`,
          barcodes: catalogueBarcodes,
          tags: catalogueTags,
          explicitPriceMinor: explicitCataloguePriceNow(),
          canRemove: canRemoveProduct,
          expectedStock: sql<number | null>`case when ${products.kind} = 'unit' then ${currentBalance(products.id)} end`,
        })
        .from(products)
        .where(
          and(
            listedProduct,
            query ? sql`(strpos(lower(${products.name}), lower(${query})) > 0 or ${products.id} in (${matchingBarcode}))` : undefined,
          ),
        )
        .orderBy(asc(sql`lower(${products.name})`), asc(products.id));
      const today =
        result[0]?.catalogueDay ??
        (
          await db.execute<{ today: string }>(sql`
      select (statement_timestamp() at time zone 'Europe/Oslo')::date::text as today
    `)
        )[0]!.today;
      return c.json({
        products: result.map(({ catalogueDay: _, explicitPriceMinor, ...product }) => ({
          ...product,
          hasCurrentSellingPrice: explicitPriceMinor !== null,
          currentPriceMinor: explicitPriceMinor ?? (product.kind === "liquor" ? defaultLiquorSellingPriceMinor : null),
        })),
        today,
      });
    },
  );

  routes.post(
    "/",
    describe({
      id: "createProduct",
      summary: "Register a product",
      body: productBodySchema,
      idempotent: true,
      response: savedIdSchema,
      status: 201,
    }),
    async (c) => {
      const { initialPrice, confirmDuplicateName, photo, previousImageUrl: _previous, ...body } = await readBody(c, productBodySchema);
      const { barcodes, tagEntries = [], ...details } = readProduct(body);
      const accountId = c.get("viewer").accountId;
      if (details.kind === "unit" && !initialPrice) throw new RequestError("Ange ett giltigt försäljningspris i kronor.");
      const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "product-registration", {
        ...details,
        barcodes,
        tagEntries,
        initialPrice,
        photo,
      });
      const photoId = await preparePhoto(db, objects, accountId, photo);
      const product = await withInventoryOperation(db, operation, async (tx) => {
        if (!confirmDuplicateName) {
          const [duplicate] = await tx
            .select({ id: products.id })
            .from(products)
            .where(and(listedProduct, sql`lower(${products.name}) = lower(${details.name})`))
            .limit(1);
          if (duplicate) throw new ConflictError("DUPLICATE_PRODUCT_NAME", "Det finns redan en produkt med det här namnet.");
        }
        const [product] = await tx.insert(products).values(details).returning();
        if (!product) throw new Error("Product insert returned no record.");
        if (photoId) await attachPhoto(tx, product.id, photoId);
        if (barcodes.length) {
          await tx.insert(productBarcodes).values(barcodes.map((barcode) => ({ barcode, productId: product.id })));
        }
        if (initialPrice) await savePrice(tx, { productId: product.id, ...initialPrice, accountId });
        await assignTags(tx, product.id, tagEntries);
        await logCatalogueChange(tx, product.id, "register", accountId);
        return { id: product.id };
      });
      log.info("product.created", { productId: product.id, actorId: accountId });
      return c.json(product, 201);
    },
  );

  routes.put(
    "/:id",
    describe({ id: "updateProduct", summary: "Replace a product's details", body: productBodySchema, response: savedIdSchema }),
    async (c) => {
      const id = recordId(c.req.param("id"));
      const {
        initialPrice: _price,
        confirmDuplicateName: _confirm,
        photo,
        previousImageUrl,
        ...body
      } = await readBody(c, productBodySchema);
      const photoId = await preparePhoto(db, objects, c.get("viewer").accountId, photo);
      await withInventoryTransaction(db, async (tx) => {
        const product = await catalogueSnapshot(tx, id);
        if (!product || product.removedAt) throw new RequestError("Produkten finns inte.", 404);
        const { barcodes, tagEntries, ...details } = readProduct(body, product);
        if (product.kind !== details.kind) {
          const [history] = await tx.execute<{ recorded: boolean }>(sql`
          select exists (select 1 from ${recordLines} where ${recordLines.productId} = ${id})
            as recorded
        `);
          if (history?.recorded) throw new RequestError("En produkt med registrerat lager eller inköp kan inte byta produkttyp.", 409);
        }
        if (photoId || details.imageUrl !== undefined) {
          if (previousImageUrl !== undefined && previousImageUrl !== product.imageUrl)
            throw new RequestError("Bilden har ändrats. Ladda om produkten.", 409);
          await retirePhoto(tx, id);
        }
        await tx.update(products).set(details).where(eq(products.id, id));
        if (photoId) await attachPhoto(tx, id, photoId);
        await tx.delete(productBarcodes).where(eq(productBarcodes.productId, id));
        if (barcodes.length) {
          await tx.insert(productBarcodes).values(barcodes.map((barcode) => ({ barcode, productId: id })));
        }
        if (tagEntries !== undefined) {
          await tx.delete(productTags).where(eq(productTags.productId, id));
          await assignTags(tx, id, tagEntries);
        }
        await logCatalogueChange(tx, id, "edit", c.get("viewer").accountId, product);
      });
      log.info("product.updated", { productId: id, actorId: c.get("viewer").accountId });
      return c.json({ id });
    },
  );

  routes.patch(
    "/:id/status",
    describe({
      id: "setProductStatus",
      summary: "Activate or deactivate a product",
      body: productStatusSchema,
      response: productStatusResultSchema,
    }),
    async (c) => {
      const id = recordId(c.req.param("id"));
      const { active } = await readBody(c, productStatusSchema);
      await withInventoryTransaction(db, async (tx) => {
        const product = await catalogueSnapshot(tx, id);
        if (!product || product.removedAt) throw new RequestError("Produkten finns inte.", 404);
        if (product.active === active) return;
        await tx.update(products).set({ active }).where(eq(products.id, id));
        await logCatalogueChange(tx, id, active ? "activate" : "deactivate", c.get("viewer").accountId, product);
      });
      log.info(active ? "product.activated" : "product.deactivated", { productId: id, actorId: c.get("viewer").accountId });
      return c.json({ id, active });
    },
  );

  routes.delete("/:id", describe({ id: "removeProduct", summary: "Remove a product", response: savedIdSchema }), async (c) => {
    const id = recordId(c.req.param("id"));
    await withInventoryTransaction(db, async (tx) => {
      // Hearts lock the product for share, so check usage after any in-flight heart has committed.
      const [product] = await tx.select({ removedAt: products.removedAt }).from(products).where(eq(products.id, id)).for("update");
      if (!product) throw new RequestError("Produkten finns inte.", 404);
      if (product.removedAt !== null) return;
      const [usage] = await tx.select({ canRemove: canRemoveProduct }).from(products).where(eq(products.id, id));
      if (!usage?.canRemove) {
        throw new RequestError("Produkten används i lagerhistoriken eller av medlemmar och kan bara inaktiveras.", 409);
      }
      const before = await catalogueSnapshot(tx, id);
      await retirePhoto(tx, id);
      await tx
        .update(products)
        .set({ active: false, imageUrl: null, removedAt: sql`statement_timestamp()` })
        .where(eq(products.id, id));
      await tx.delete(productBarcodes).where(eq(productBarcodes.productId, id));
      await logCatalogueChange(tx, id, "remove", c.get("viewer").accountId, before);
    });
    log.info("product.removed", { productId: id, actorId: c.get("viewer").accountId });
    return c.json({ id });
  });

  routes.get(
    "/:id/changes",
    describe({ id: "listProductChanges", summary: "A product's catalogue changes", response: catalogueChangeListSchema }),
    async (c) => {
      const id = recordId(c.req.param("id"));
      return c.json(
        await db
          .select({
            id: catalogueChanges.id,
            action: catalogueChanges.action,
            fields: catalogueChanges.fields,
            recordedAt: catalogueChanges.recordedAt,
            recordedBy: auditActorName(catalogueChanges.actorName),
          })
          .from(catalogueChanges)
          .where(eq(catalogueChanges.productId, id))
          .orderBy(desc(catalogueChanges.recordedAt), desc(catalogueChanges.id)),
      );
    },
  );

  routes.get(
    "/:id/prices",
    describe({ id: "listProductPrices", summary: "A product's selling prices", response: priceEntryListSchema }),
    async (c) => {
      const id = recordId(c.req.param("id"));
      const [product] = await db
        .select({ id: products.id })
        .from(products)
        .where(and(listedProduct, eq(products.id, id)));
      if (!product) throw new RequestError("Produkten finns inte.", 404);
      const entries = await db
        .select({
          id: records.id,
          status: records.status,
          amountMinor: priceRecords.amountMinor,
          effectiveDate: priceRecords.effectiveDate,
          savedAt: records.recordedAt,
          savedBy: records.actorName,
          voidedAt: records.voidedAt,
          voidedBy: records.voidedByName,
          voidReason: records.voidReason,
        })
        .from(priceRecords)
        .innerJoin(records, eq(records.id, priceRecords.recordId))
        .where(eq(priceRecords.productId, id))
        .orderBy(desc(priceRecords.effectiveDate), desc(records.recordedAt), desc(records.id));
      return c.json(
        entries.map((entry) => ({
          ...entry,
          savedAt: entry.savedAt.toISOString(),
          voidedAt: entry.voidedAt?.toISOString() ?? null,
        })),
      );
    },
  );

  routes.post(
    "/:id/prices",
    describe({
      id: "saveProductPrice",
      summary: "Save a selling price",
      body: priceSchema,
      idempotent: true,
      response: savedIdSchema,
      status: 201,
    }),
    async (c) => {
      const productId = recordId(c.req.param("id"));
      const price = await readBody(c, priceSchema);
      const { accountId } = c.get("viewer");
      const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "price", { productId, ...price });
      const saved = await withInventoryOperation(db, operation, async (tx) => {
        const [product] = await tx
          .select({ id: products.id })
          .from(products)
          .where(and(listedProduct, eq(products.id, productId)));
        if (!product) throw new RequestError("Produkten finns inte.", 404);
        return savePrice(tx, { productId, ...price, accountId });
      });
      log.info("product.price_saved", { productId, actorId: accountId });
      return c.json({ id: saved.id }, 201);
    },
  );

  return routes;
}
