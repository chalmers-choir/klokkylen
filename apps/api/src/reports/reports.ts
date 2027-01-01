import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { emptyReports, products, records } from "../db/schema";
import { visibleFridgeDrink } from "../fridge/visibility";
import { RequestError } from "../http-input";
import { withInventoryTransaction } from "../inventory/transaction";
import { currentBalance } from "../ledger";
import type { GroupForAdmins } from "../notifications/groups";

export const pendingReport = and(isNull(emptyReports.countId), isNull(emptyReports.supersededAt));

export const hasPendingReport = sql<boolean>`exists (select 1 from ${emptyReports}
  where ${emptyReports.productId} = ${products.id} and ${pendingReport})`;

export function addEmptyReport(db: PostgresJsDatabase, productId: string, reporterId: string, groupForAdmins?: GroupForAdmins) {
  return withInventoryTransaction(db, async (tx) => {
    const [drink] = await tx
      .select({ quantity: currentBalance(products.id) })
      .from(products)
      .where(and(eq(products.id, productId), visibleFridgeDrink));
    if (!drink) throw new RequestError("Drycken finns inte i kylen.", 404);
    if (drink.quantity <= 0) throw new RequestError("Drycken är redan slut.", 409);

    const [report] = await tx
      .insert(emptyReports)
      .values({ productId, reporterId })
      .onConflictDoNothing()
      .returning({ id: emptyReports.id });
    if (!report) throw new RequestError("Drycken har redan rapporterats som slut.", 409);
    await groupForAdmins?.(tx, "empty-report", report.id);
    return report;
  });
}

export async function supersedePendingReports(
  db: PostgresJsDatabase,
  productIds: string[],
  source: { countId: string } | { stockPurchaseId: string },
) {
  if (!productIds.length) return;
  const countTime =
    "countId" in source ? db.select({ effectiveAt: records.effectiveAt }).from(records).where(eq(records.id, source.countId)) : undefined;
  await db
    .update(emptyReports)
    .set({
      supersededAt: sql`clock_timestamp()`,
      ...("countId" in source ? { supersededByCountId: source.countId } : { supersededByStockPurchaseId: source.stockPurchaseId }),
    })
    .where(and(inArray(emptyReports.productId, productIds), pendingReport, countTime && lt(emptyReports.reportedAt, countTime)));
}
