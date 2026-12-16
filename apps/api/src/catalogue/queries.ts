import { eq, getColumns, isNull, sql } from "drizzle-orm";
import {
  drinkHearts,
  emptyReports,
  liquorBottles,
  productBalances,
  productBarcodes,
  products,
  productTags,
  recordLines,
  tags,
} from "../db/schema";

export const listedProduct = isNull(products.removedAt);

// Saved price records and catalogue changes are retained when a product is removed.
export const canRemoveProduct = sql<boolean>`not (
  exists (select 1 from ${recordLines} where ${recordLines.productId} = "products"."id")
  or exists (select 1 from ${productBalances} where ${productBalances.productId} = "products"."id")
  or exists (select 1 from ${liquorBottles} where ${liquorBottles.productId} = "products"."id")
  or exists (select 1 from ${emptyReports} where ${emptyReports.productId} = "products"."id")
  or exists (select 1 from ${drinkHearts} where ${drinkHearts.productId} = "products"."id")
)`;

export const catalogueTags = sql<string[]>`array(
  select ${tags.name} from ${productTags} join ${tags} on ${tags.key} = ${productTags.tagKey}
  where ${productTags.productId} = ${products.id} order by ${tags.key}
)`;

export const catalogueBarcodes = sql<string[]>`array(
  select ${productBarcodes.barcode} from ${productBarcodes}
  where ${productBarcodes.productId} = ${products.id} order by ${productBarcodes.barcode}
)`;

export async function catalogueSnapshot(db: import("drizzle-orm/postgres-js").PostgresJsDatabase, id: string) {
  const [product] = await db
    .select({
      ...getColumns(products),
      barcodes: catalogueBarcodes,
      tags: catalogueTags,
    })
    .from(products)
    .where(eq(products.id, id));
  return product;
}
