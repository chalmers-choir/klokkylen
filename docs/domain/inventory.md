# Inventory

Klokkylen keeps stock like a bank account. Each record posts **stock movements**, plus or minus, and every movement stores the balance after it. The **current balance** is the latest of these, also kept beside the product so it's quick to read. The movements are the truth; the balance can always be worked out from them.

[ADR 0003](../adr/0003-stock-ledger-with-void-instead-of-corrections.md) explains why it was built this way, and the [glossary](glossary.md) defines the terms.

## Units

- **Drinks** are counted in cans and bottles. Packs on a purchase are converted to single units.
- **Liquor** is measured in millilitres per bottle. A liquor product's balance is what remains in all its bottles together.
- **Money** is in öre. Costs per unit can have fractions, which are kept until an amount is shown.

## What each record does

| Record                        | Movement                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| Purchase (Inköp)              | Adds what arrived. Each liquor bottle arrives full.                                |
| Stock count (Inventering)     | The counted amount minus the balance just before. Can be plus, minus or zero.      |
| Waste (Svinn), representation | Takes out what was lost or given away. For liquor, an amount from a chosen bottle. |
| Empty a bottle (Töm)          | Takes out whatever remained in the bottle.                                         |
| Open a bottle (Öppna)         | Nothing. It only marks the bottle as opened.                                       |
| Price                         | Nothing. See [valuation](valuation.md).                                            |

## An example

A beer is bought twice, counted, and one can is dropped:

| Day | Record                | Movement | Balance | Average cost |
| --- | --------------------- | -------: | ------: | -----------: |
| Mon | Purchase, 24 at 10 kr |      +24 |      24 |        10 kr |
| Wed | Purchase, 24 at 12 kr |      +24 |      48 |        11 kr |
| Fri | Count: 40 found       |       −8 |      40 |        11 kr |
| Sat | Waste: 1              |       −1 |      39 |        11 kr |

The 8 missing cans become unrecorded sales.

### Adding something late

On Sunday someone finds Thursday's receipt: 12 cans at 14 kr. The purchase is saved with Thursday as its effective time, and everything after it is worked out again:

| Day     | Record                    | Movement | Balance | Average cost |
| ------- | ------------------------- | -------: | ------: | -----------: |
| **Thu** | **Purchase, 12 at 14 kr** |  **+12** |  **60** | **11.60 kr** |
| Fri     | Count: 40 found           |      −20 |      40 |     11.60 kr |
| Sat     | Waste: 1                  |       −1 |      39 |     11.60 kr |

The balance after the count is still 40, because someone counted 40 cans. Only the difference grew, from 8 to 20. A count is an anchor: earlier changes can't move the balance past it, though the average cost carries on.

### Undoing a mistake

Voiding Thursday's purchase removes its movement and works out the days after it again, which gives the first table back. Voiding Friday's count instead would leave Saturday at 47. The voided record stays in **Händelser** with who voided it, when, why and what it had moved. To correct a record, void it and enter it again.

### A bottle of liquor

A 700 ml bottle bought for 350 kr costs 0.50 kr per ml. A count finds it 60% full, 420 ml. The movement is −280 ml, and the bottle counts as opened. **Töm** later takes out the last 420 ml.

## Time and order

Every record has an **effective time**, when it happened, and a **recorded time**, when it was saved. Stock follows the effective time.

- A record dated more than 7 days back needs a reason.
- A record can't be in the future. A device clock up to five minutes ahead is accepted and set to the recorded time. Only a price can start on a later date.
- At the same effective time, purchases come first. Other records follow in the order they were saved. A count therefore includes a delivery with the same time.

After a late record or a void, movements are worked out again in this order until one comes out exactly as it was stored. Everything after that point is already right.

## Stock counts

- A **partial count** covers only the drinks and bottles entered. Blank means not counted; zero means none were found.
- A **full count** must also settle the **zero check**: every active drink that has been in stock before, inactive drinks with expected stock, and every bottle that should be there or has a negative balance.
- A surplus is added at the average cost, or at the fallback cost described in [valuation](valuation.md#when-a-cost-is-missing).
- A liquor bottle nobody knew about enters at its counted amount and the catalogue's purchase price, which must be set.

## Rules that must hold

1. Saved records never change. They're voided and entered again.
2. The stored movements equal what you get by replaying all saved, non-voided records in order.
3. The current balance equals the balance after the last movement. For liquor it is also the sum of its bottles.
4. After a count, the balance is what was counted, whatever changes before it.
5. A movement and its record are saved together, or not at all.
6. Changes to stock happen one at a time, and nothing the change depends on is read before its turn.
7. A balance may be negative. It's flagged, not hidden or blocked, and the next count puts it right.

## In the code

| What                              | Where                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------ |
| What each kind of record moves    | [`ledger/rules.ts`](../../apps/api/src/ledger/rules.ts)                                                |
| Running balance and average cost  | [`ledger/running.ts`](../../apps/api/src/ledger/running.ts)                                            |
| Saving and voiding                | [`ledger/posting.ts`](../../apps/api/src/ledger/posting.ts)                                            |
| Working out later movements again | [`ledger/repost.ts`](../../apps/api/src/ledger/repost.ts)                                              |
| Bottles                           | [`ledger/bottles.ts`](../../apps/api/src/ledger/bottles.ts)                                            |
| Counts and the zero check         | [`stock-counts/save.ts`](../../apps/api/src/stock-counts/save.ts)                                      |
| Lock and retries                  | [Stock writes](../architecture.md#stock-writes)                                                        |
| Proof that rules 2 to 4 hold      | [`ledger.property.integration.test.ts`](../../apps/api/src/ledger/ledger.property.integration.test.ts) |

[Testing](../testing.md#what-inventory-changes-must-keep-true) lists the other suites.
