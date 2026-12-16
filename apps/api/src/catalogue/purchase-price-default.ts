import { eq, sql } from "drizzle-orm";
import { catalogueChanges, products } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";

export async function updatePurchasePriceDefaults(tx: InventoryTransaction, prices: ReadonlyMap<string, number>, accountId: string | null) {
  for (const [productId, after] of prices) {
    const [product] = await tx.select({ before: products.defaultPurchasePriceMinor }).from(products).where(eq(products.id, productId));
    if (!product || product.before === after) continue;
    await tx.update(products).set({ defaultPurchasePriceMinor: after }).where(eq(products.id, productId));
    await tx.insert(catalogueChanges).values({
      productId,
      action: "purchase-price",
      accountId,
      recordedAt: sql`statement_timestamp()`,
      fields: { purchasePriceMinor: { before: product.before, after } },
    });
  }
}
