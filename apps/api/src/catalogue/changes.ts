import type { CatalogueChange, CatalogueField, CatalogueFieldsChanged, ProductDetails } from "@klokkylen/contracts/catalogue";
import { sql } from "drizzle-orm";
import { catalogueChanges } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";
import { catalogueSnapshot } from "./queries";

type Snapshot = NonNullable<Awaited<ReturnType<typeof catalogueSnapshot>>>;

function auditFields({ id: _id, defaultPurchasePriceMinor, removedAt, ...product }: Snapshot) {
  return {
    ...product,
    purchasePriceMinor: defaultPurchasePriceMinor,
    removedAt: removedAt?.toISOString() ?? null,
  } satisfies ProductDetails & { active: boolean; removedAt: string | null };
}

export async function logCatalogueChange(
  tx: InventoryTransaction,
  productId: string,
  action: CatalogueChange["action"],
  accountId: string | null,
  previous?: Snapshot,
) {
  const current = await catalogueSnapshot(tx, productId);
  if (!current) throw new Error("Missing product when recording catalogue change");
  const fields: CatalogueFieldsChanged = {};
  const before = previous && auditFields(previous);
  const after = auditFields(current);
  for (const field of Object.keys(after) as CatalogueField[]) {
    const oldValue = before?.[field] ?? null;
    const newValue = after[field];
    if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) fields[field] = { before: oldValue, after: newValue };
  }
  if (Object.keys(fields).length)
    await tx.insert(catalogueChanges).values({ productId, action, accountId, fields, recordedAt: sql`statement_timestamp()` });
}
