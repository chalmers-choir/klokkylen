import { and, asc, desc, eq, getColumns, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { auditActorName } from "../auth/audit-actor-name";
import type { ViewerEnv } from "../auth/viewer";
import { catalogueChanges, products, productBarcodes, productTags, tags, priceRecords, records, recordLines } from "../db/schema";
import { ConflictError, RequestError, readBody, readText, recordId } from "../http-input";
import { currentBalance, savePrice } from "../ledger";
import { withInventoryTransaction } from "../inventory/transaction";
import { inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { defaultLiquorSellingPriceMinor, defaultPourMl } from "@klokkylen/contracts/catalogue";
import { parsePriceBody } from "@klokkylen/contracts/price-wire";
import { readProduct } from "./input";
import { lookupBarcode } from "./open-food-facts";
import { explicitCataloguePriceNow } from "./pricing";
import { canRemoveProduct, catalogueTags, listedProduct } from "./queries";
import { routeErrors } from "../http-errors";


async function assignTags(db: PostgresJsDatabase, productId: string, entries: (typeof tags.$inferInsert)[]) {
  if (!entries.length) return;
  await db.insert(tags).values(entries).onConflictDoNothing();
  await db.insert(productTags).values(entries.map(({ key }) => ({ productId, tagKey: key })));
}

export function catalogueRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) {
    return routes.all("*", (c) => c.json({ error: "Produktkatalogen är inte tillgänglig just nu." }, 503));
  }

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });

  routes.onError(routeErrors({
    failure: { error: "Det gick inte att hantera produktkatalogen. Försök igen." },
    expected: (error) => {
      const cause = error.cause ?? error;
      const constraint = cause && typeof cause === "object" && "constraint_name" in cause ? cause.constraint_name : undefined;
      if (constraint === "product_barcodes_pkey") return { status: 409, body: { error: "Streckkoden är redan kopplad till en annan produkt." } };
    },
  }));

  routes.get("/barcode-lookup/:barcode", async (c) => {
    const barcode = c.req.param("barcode");
    if (!/^\d{8,14}$/.test(barcode)) throw new RequestError("Ange en streckkod med 8 till 14 siffror.");
    try {
      return c.json({ product: await lookupBarcode(barcode) });
    } catch {
      return c.json({ error: "Open Food Facts svarar inte just nu." }, 502);
    }
  });

  routes.get("/tags", async (c) => {
    const entries = await db.select({ name: tags.name }).from(tags).orderBy(asc(tags.key));
    return c.json(entries.map(({ name }) => name));
  });

  routes.get("/", async (c) => {
    const search = c.req.query("q")?.trim();
    const query = search ? readText(search, "Sökningen", 160) : "";
    const matchingBarcode = db.select({ productId: productBarcodes.productId })
      .from(productBarcodes).where(eq(productBarcodes.barcode, query));
    const { defaultPurchasePriceMinor, removedAt: _removedAt, ...productColumns } = getColumns(products);
    const result = await db.select({
      catalogueDay: sql<string>`(statement_timestamp() at time zone 'Europe/Oslo')::date::text`,
      ...productColumns,
      purchasePriceMinor: defaultPurchasePriceMinor,
      pourMl: sql<number | null>`case when ${products.kind} = 'liquor' then coalesce(${products.pourMl}, ${defaultPourMl}) end`,
      barcodes: sql<string[]>`array(
        select ${productBarcodes.barcode} from ${productBarcodes}
        where ${productBarcodes.productId} = ${products.id} order by ${productBarcodes.barcode}
      )`,
      tags: catalogueTags,
      explicitPriceMinor: explicitCataloguePriceNow(),
      canRemove: canRemoveProduct,
      expectedStock: sql<number | null>`case when ${products.kind} = 'unit' then ${currentBalance(products.id)} end`,
    }).from(products)
      .where(and(listedProduct, query ? sql`(strpos(lower(${products.name}), lower(${query})) > 0 or ${products.id} in (${matchingBarcode}))` : undefined))
      .orderBy(asc(sql`lower(${products.name})`), asc(products.id));
    const today = result[0]?.catalogueDay ?? (await db.execute<{ today: string }>(sql`
      select (statement_timestamp() at time zone 'Europe/Oslo')::date::text as today
    `))[0]!.today;
    return c.json({
      products: result.map(({ catalogueDay: _, explicitPriceMinor, ...product }) => ({
        ...product,
        hasCurrentSellingPrice: explicitPriceMinor !== null,
        currentPriceMinor: explicitPriceMinor ?? (product.kind === "liquor" ? defaultLiquorSellingPriceMinor : null),
      })),
      today,
    });
  });

  routes.post("/", async (c) => {
    const body = await readBody(c);
    const { barcodes, tagEntries = [], ...details } = readProduct(body);
    const accountId = c.get("viewer").accountId;
    const initialPrice = body.initialPrice === undefined || body.initialPrice === null ? null : parsePriceBody(body.initialPrice);
    if (initialPrice && "error" in initialPrice) throw new RequestError(initialPrice.error);
    if (details.kind === "unit" && !initialPrice) throw new RequestError("Ange ett giltigt försäljningspris i kronor.");
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "product-registration", {
      ...details, barcodes, tagEntries, initialPrice: initialPrice?.value ?? null,
    });
    const product = await withInventoryOperation(db, operation, async (tx) => {
      if (body.confirmDuplicateName !== true) {
        const [duplicate] = await tx.select({ id: products.id }).from(products)
          .where(and(listedProduct, sql`lower(${products.name}) = lower(${details.name})`)).limit(1);
        if (duplicate) throw new ConflictError("DUPLICATE_PRODUCT_NAME", "Det finns redan en produkt med det här namnet.");
      }
      const [product] = await tx.insert(products).values(details).returning();
      if (!product) throw new Error("Product insert returned no record.");
      if (barcodes.length) {
        await tx.insert(productBarcodes).values(barcodes.map((barcode) => ({ barcode, productId: product.id })));
      }
      if (initialPrice) await savePrice(tx, { productId: product.id, ...initialPrice.value, accountId });
      await tx.insert(catalogueChanges).values({ productId: product.id, action: "register", accountId });
      await assignTags(tx, product.id, tagEntries);
      return { id: product.id };
    });
    return c.json(product, 201);
  });

  routes.put("/:id", async (c) => {
    const id = recordId(c.req.param("id"));
    const body = await readBody(c);
    await withInventoryTransaction(db, async (tx) => {
      const [product] = await tx.select({
        kind: products.kind, alcoholByVolume: products.alcoholByVolume, imageUrl: products.imageUrl,
        defaultPurchasePriceMinor: products.defaultPurchasePriceMinor,
      }).from(products).where(and(listedProduct, eq(products.id, id))).for("update");
      if (!product) throw new RequestError("Produkten finns inte.", 404);
      const { barcodes, tagEntries, ...details } = readProduct(body, product);
      if (product.kind !== details.kind) {
        const [history] = await tx.execute<{ recorded: boolean }>(sql`
          select exists (select 1 from ${recordLines} where ${recordLines.productId} = ${id})
            as recorded
        `);
        if (history?.recorded) throw new RequestError("En produkt med registrerat lager eller inköp kan inte byta produkttyp.", 409);
      }
      await tx.update(products).set(details).where(eq(products.id, id));
      await tx.delete(productBarcodes).where(eq(productBarcodes.productId, id));
      if (barcodes.length) {
        await tx.insert(productBarcodes).values(barcodes.map((barcode) => ({ barcode, productId: id })));
      }
      if (tagEntries !== undefined) {
        await tx.delete(productTags).where(eq(productTags.productId, id));
        await assignTags(tx, id, tagEntries);
      }
      await tx.insert(catalogueChanges).values({ productId: id, action: "edit", accountId: c.get("viewer").accountId });
    });
    return c.json({ id });
  });

  routes.patch("/:id/status", async (c) => {
    const id = recordId(c.req.param("id"));
    const { active } = await readBody(c);
    if (typeof active !== "boolean") throw new RequestError("Välj om produkten ska vara aktiv.");
    await withInventoryTransaction(db, async (tx) => {
      const [product] = await tx.update(products).set({ active }).where(and(listedProduct, eq(products.id, id))).returning();
      if (!product) throw new RequestError("Produkten finns inte.", 404);
      await tx.insert(catalogueChanges).values({
        productId: id, action: active ? "activate" : "deactivate", accountId: c.get("viewer").accountId,
      });
    });
    return c.json({ id, active });
  });

  routes.delete("/:id", async (c) => {
    const id = recordId(c.req.param("id"));
    await withInventoryTransaction(db, async (tx) => {
      // Hearts lock the product for share, so check usage after any in-flight heart has committed.
      const [product] = await tx.select({ removedAt: products.removedAt }).from(products)
        .where(eq(products.id, id)).for("update");
      if (!product) throw new RequestError("Produkten finns inte.", 404);
      if (product.removedAt !== null) return;
      const [usage] = await tx.select({ canRemove: canRemoveProduct }).from(products).where(eq(products.id, id));
      if (!usage?.canRemove) {
        throw new RequestError("Produkten används i lagerhistoriken eller av medlemmar och kan bara inaktiveras.", 409);
      }
      await tx.update(products).set({ active: false, removedAt: sql`statement_timestamp()` }).where(eq(products.id, id));
      await tx.delete(productBarcodes).where(eq(productBarcodes.productId, id));
      await tx.insert(catalogueChanges).values({ productId: id, action: "remove", accountId: c.get("viewer").accountId });
    });
    return c.json({ id });
  });

  routes.get("/:id/changes", async (c) => {
    const id = recordId(c.req.param("id"));
    return c.json(await db.select({
      id: catalogueChanges.id,
      action: catalogueChanges.action,
      recordedAt: catalogueChanges.recordedAt,
      recordedBy: auditActorName(catalogueChanges.actorName),
    }).from(catalogueChanges).where(eq(catalogueChanges.productId, id))
      .orderBy(desc(catalogueChanges.recordedAt), desc(catalogueChanges.id)));
  });

  routes.get("/:id/prices", async (c) => {
    const id = recordId(c.req.param("id"));
    const [product] = await db.select({ id: products.id }).from(products).where(and(listedProduct, eq(products.id, id)));
    if (!product) throw new RequestError("Produkten finns inte.", 404);
    const entries = await db.select({
      id: records.id,
      status: records.status,
      amountMinor: priceRecords.amountMinor,
      effectiveDate: priceRecords.effectiveDate,
      savedAt: records.recordedAt,
      savedBy: records.actorName,
      voidedAt: records.voidedAt,
      voidedBy: records.voidedByName,
      voidReason: records.voidReason,
    }).from(priceRecords).innerJoin(records, eq(records.id, priceRecords.recordId))
      .where(eq(priceRecords.productId, id))
      .orderBy(desc(priceRecords.effectiveDate), desc(records.recordedAt), desc(records.id));
    return c.json(entries.map((entry) => ({
      ...entry, savedAt: entry.savedAt.toISOString(), voidedAt: entry.voidedAt?.toISOString() ?? null,
    })));
  });

  routes.post("/:id/prices", async (c) => {
    const productId = recordId(c.req.param("id"));
    const parsed = parsePriceBody(await readBody(c));
    if ("error" in parsed) throw new RequestError(parsed.error);
    const { accountId } = c.get("viewer");
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "price", { productId, ...parsed.value });
    const saved = await withInventoryOperation(db, operation, async (tx) => {
      const [product] = await tx.select({ id: products.id }).from(products).where(and(listedProduct, eq(products.id, productId)));
      if (!product) throw new RequestError("Produkten finns inte.", 404);
      return savePrice(tx, { productId, ...parsed.value, accountId });
    });
    return c.json({ id: saved.id }, 201);
  });

  return routes;
}
