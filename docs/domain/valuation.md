# Valuation

**Lagervärde** shows what the stock is worth, now or at an earlier time, as **Inköpsvärde** (what was paid) and **Försäljningsvärde** (what it would sell for). Drinks and liquor are shown separately. Deposits (pant) are never included.

Values are read from the [stock ledger](inventory.md), so a late record or a void also changes past values.

## Purchase cost

**Drinks** use a moving average. A purchase adds its cost to the average, weighted by quantity: 24 cans at 10 kr and 24 at 12 kr give 11 kr. Taking drinks out doesn't change the average. When nothing was left, the next purchase sets it. The cost per unit is the line's net amount after discounts divided by the units.

**Liquor** keeps the cost of each bottle, spread over its volume. A 700 ml bottle bought for 350 kr with 420 ml left is worth 210 kr.

### When a cost is missing

A count can find drinks nobody recorded buying. They're added at the first of these that is known:

1. The drink's average cost.
2. The opening cost entered with the count.
3. The catalogue's **Förvalt inköpspris** when the count was saved.

Every new product needs a **Förvalt inköpspris**, so this normally covers it. An older product without one gets cost 0, and **Lagervärde** flags those drinks. When a later purchase has a known cost, the uncosted stock takes that cost too, so it isn't averaged in as free. A cost entered as zero counts as known.

When entering a receipt, **Förvalt inköpspris** is only a suggestion. The purchase uses what was actually paid.

## Selling price

Prices are records with a start date. The price at a given time is the latest saved, non-voided one whose date, in Oslo time, has come. Drinks are priced per unit. Liquor is priced per shot: 40 ml unless the product says otherwise, and 20 kr if no price is set. A drink without a price is flagged.

A wrong price is voided and entered again.

## Estimated profit

Klokkylen doesn't record sales, so **profit** is estimated from stock counts. Whatever a count finds missing is treated as sold at the price on the day of the count:

> 8 cans missing, price 15 kr, average cost 11 kr: 8 × (15 − 11) = 32 kr

For liquor the amount is converted to shots: 280 ml missing at 40 ml and 30 kr a shot is 210 kr, minus 140 kr in bottle cost, so 70 kr.

It is an estimate. Missing drinks may have been lost, given away without being recorded, or miscounted. Recorded waste and representation aren't counted as sales, and surpluses don't reduce the estimate. Drinks without a known cost or price are left out and shown as unvalued. [Recording real sales from Hub](https://github.com/chalmers-choir/klokkylen/issues/115) is planned.

## History

**Historik** shows value and stock size over time. Each point is the state at the end of a day in Oslo time; the 24-hour view shows every change. A point always matches **Lagervärde** at the same time.

Liquor stock is shown in **Standardglas**, 12 g of alcohol, so bottles of different strengths can be added up. A product without a known alcohol content is flagged.

## In the code

| What                   | Where                                                                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Average cost           | [`ledger/running.ts`](../../apps/api/src/ledger/running.ts)                                                                        |
| Price at a time        | [`catalogue/pricing.ts`](../../apps/api/src/catalogue/pricing.ts)                                                                  |
| Values at a time       | [`valuation/queries.ts`](../../apps/api/src/valuation/queries.ts)                                                                  |
| Profit and top sellers | [`history/profit.ts`](../../apps/api/src/history/profit.ts), [`history/top-sellers.ts`](../../apps/api/src/history/top-sellers.ts) |
| History                | [`history/inventory.ts`](../../apps/api/src/history/inventory.ts)                                                                  |
| Tests                  | [`valuation.integration.test.ts`](../../apps/api/src/valuation/valuation.integration.test.ts)                                      |
