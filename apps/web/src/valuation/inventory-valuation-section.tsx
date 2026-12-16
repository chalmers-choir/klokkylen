import type { HistoryRange } from "@klokkylen/contracts/history";
import type { InventoryValuation, InventoryView } from "@klokkylen/contracts/valuation";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { formatPrice } from "~/catalogue/format";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { valuationQuery } from "./api";

const count = new Intl.NumberFormat("sv-SE");

export function InventoryValuationSection({ range, view }: { range: HistoryRange; view: InventoryView }) {
  const valuation = useQuery(valuationQuery);

  return (
    <section aria-labelledby="inventory-valuation">
      <h2 id="inventory-valuation" className="mb-3 text-xl font-semibold">
        Aktuellt lagervärde
      </h2>
      {valuation.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Beräknar lagervärde…
        </p>
      )}
      {valuation.isError && (
        <Alert variant="destructive">
          <AlertTitle>{valuation.error.message}</AlertTitle>
          <Button type="button" variant="link" className="w-fit px-0" onClick={() => void valuation.refetch()}>
            Försök igen
          </Button>
        </Alert>
      )}
      {valuation.data && <ValuationTotals value={valuation.data} view={view} range={range} />}
    </section>
  );
}

function ValuationTotals({ value, view, range }: { value: InventoryValuation; view: InventoryView; range: HistoryRange }) {
  const figures = value.inventory[view];
  const items = view === "drinks" ? "drycker" : "flaskor";
  const negativeBalances = value.negativeBalances.filter((item) => item.kind === (view === "drinks" ? "unit" : "liquor"));
  return (
    <div className="rounded-xl border bg-card p-4 sm:p-5">
      {negativeBalances.length > 0 && (
        <div role="alert" className="mb-4 rounded-md bg-muted px-3 py-2 text-sm">
          <p>Negativt lagersaldo:</p>
          <ul>
            {negativeBalances.map((item) => (
              <li key={item.productId}>
                {item.name}: {count.format(item.quantity)}
                {item.kind === "liquor" ? " ml" : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <section>
          <h3 className="font-semibold">Inköpsvärde</h3>
          <p className="text-2xl font-semibold tabular-nums">{formatPrice(figures.purchaseValueMinor)}</p>
          {figures.unknownCost > 0 && <p className="text-sm text-muted-foreground">Delsumma med känt värde</p>}
          {view === "drinks" && figures.unknownCost > 0 && (
            <details className="group mt-2 rounded-md bg-muted px-3 text-sm">
              <summary className="cursor-pointer py-3">
                <span className="font-medium">{count.format(figures.unknownCost)} st. utan känt inköpspris</span>
                <span className="ml-2 text-primary underline underline-offset-2 group-open:hidden">Visa berörda produkter</span>
                <span className="ml-2 hidden text-primary underline underline-offset-2 group-open:inline">Dölj berörda produkter</span>
              </summary>
              <ul className="divide-y border-t pb-2">
                {value.uncostedDrinks.map(({ productId, name, quantity, countId }) => (
                  <li key={productId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2">
                    <span className="wrap-anywhere">
                      {name} <span className="font-medium">· {count.format(quantity)} st.</span>
                    </span>
                    <Link
                      to="/admin/records"
                      search={
                        countId
                          ? { record: { kind: "count", id: countId }, returnToStatistics: range }
                          : { products: [productId], kinds: ["stock-count"] }
                      }
                      aria-label={`${countId ? "Visa inventering" : "Visa inventeringar"} för ${name}`}
                      className="text-primary underline underline-offset-2"
                    >
                      {countId ? "Visa inventering" : "Visa inventeringar"}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {view === "liquor" && figures.unknownCost > 0 && (
            <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">Flaskor utan känt inköpspris: {count.format(figures.unknownCost)}</p>
          )}
        </section>
        <section>
          <h3 className="font-semibold">Försäljningsvärde</h3>
          <p className="text-2xl font-semibold tabular-nums">{formatPrice(figures.sellingValueMinor)}</p>
          {(figures.missingSellingPrice > 0 || figures.unknownMeasurements > 0) && (
            <p className="text-sm text-muted-foreground">Delsumma med känt värde</p>
          )}
          {figures.missingSellingPrice > 0 && (
            <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">
              Försäljningspris saknas ({items}) {count.format(figures.missingSellingPrice)}
            </p>
          )}
          {figures.unknownMeasurements > 0 && (
            <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">
              Volym eller alkoholhalt saknas (flaskor) {count.format(figures.unknownMeasurements)}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
