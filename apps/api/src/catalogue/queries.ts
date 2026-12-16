import { isNull, sql } from "drizzle-orm";
import { drinkHearts, emptyReports, liquorBottles, productBalances, products, productTags, recordLines, tags } from "../db/schema";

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
