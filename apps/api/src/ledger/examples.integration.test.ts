import { afterAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { products, stockMovements } from "../db/schema";
import { testDatabase } from "../db/test-database";
import { withInventoryTransaction } from "../inventory/transaction";
import { post, voidRecord, type KindToPost } from "./index";

const client = testDatabase({ max: 1 });
const db = drizzle({ client });
afterAll(() => client.end());

// The tables in docs/domain/inventory.md. Update both together.
test("the documented example holds through a late purchase and voids", async () => {
  const [beer] = await db
    .insert(products)
    .values({ name: `Example ${crypto.randomUUID()}`, kind: "unit", shelf: "beer", container: "can", defaultPurchasePriceMinor: 1000 })
    .returning({ id: products.id });
  const productId = beer!.id;
  const monday = Date.now() - 6 * 86_400_000;
  const save = (kind: KindToPost, day: number, quantity: number, unitCostMinor: number | null = null) =>
    withInventoryTransaction(db, (tx) =>
      post(tx, {
        kind,
        effectiveAt: new Date(monday + day * 86_400_000),
        backdatingReason: null,
        note: null,
        accountId: null,
        wasteReason: kind === "waste" ? "broken" : null,
        lines: [{ productId, quantity, unitCostMinor, note: null }],
      }),
    );
  const undo = (recordId: string) => withInventoryTransaction(db, (tx) => voidRecord(tx, { recordId, reason: "Example", accountId: null }));
  const movements = async () =>
    (await db.select().from(stockMovements).where(eq(stockMovements.productId, productId)).orderBy(stockMovements.effectiveAt)).map(
      ({ quantity, balanceAfter, averageCostAfterMinor }) => [quantity, balanceAfter, Number(averageCostAfterMinor)],
    );

  await save("stock-purchase", 0, 24, 1000);
  await save("stock-purchase", 2, 24, 1200);
  const count = await save("stock-count", 4, 40);
  await save("waste", 5, 1);
  const first = [
    [24, 24, 1000],
    [24, 48, 1100],
    [-8, 40, 1100],
    [-1, 39, 1100],
  ];
  expect(await movements()).toEqual(first);

  const late = await save("stock-purchase", 3, 12, 1400);
  expect(await movements()).toEqual([
    [24, 24, 1000],
    [24, 48, 1100],
    [12, 60, 1160],
    [-20, 40, 1160],
    [-1, 39, 1160],
  ]);

  await undo(late.id);
  expect(await movements()).toEqual(first);

  await undo(count.id);
  expect((await movements()).at(-1)).toEqual([-1, 47, 1100]);
});
