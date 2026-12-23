import type { SaveStockPurchaseBody, StockPurchaseErrorCode } from "@klokkylen/contracts/stock-purchases";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { getStockPurchase, listStockPurchases, saveStockPurchase as postStockPurchase } from "~/api/generated";
import { listPage, listPaging, pageQueryRefresh } from "~/api/page-query";
import { apiRequest } from "~/api/request";
import { submitInventoryOperation } from "~/inventory/operation";

const failures = {
  fallback: "Det gick inte att nå inköpen. Försök igen.",
  invalid: "Det gick inte att läsa inköpets uppgifter. Försök igen.",
  messages: {
    OPERATION_KEY_CONFLICT: "Sparförsöket matchar en tidigare begäran. Kontrollera inköpen innan du försöker igen.",
    INVALID_INPUT: "Kontrollera inköpets uppgifter och försök igen.",
    NOT_FOUND: "Inköpet eller drycken finns inte.",
    FUTURE_EFFECTIVE_TIME: "Ankomsttiden kan vara högst fem minuter fram i tiden.",
    REASON_REQUIRED: "Ange en anledning när ankomsttiden är mer än 7 dagar bakåt i tiden.",
    RECORD_ALREADY_VOID: "Inköpet är redan makulerat.",
  } satisfies Partial<Record<StockPurchaseErrorCode, string>>,
};

/** Stock purchases, newest first, a page at a time. */
export const stockPurchasesQuery = infiniteQueryOptions({
  ...pageQueryRefresh,
  ...listPaging,
  queryKey: ["stock-purchases"],
  queryFn: ({ signal, pageParam }) =>
    apiRequest((options) => listStockPurchases({ query: listPage(pageParam), ...options }), failures, signal),
});

export function stockPurchaseQuery(id: string) {
  return queryOptions({
    queryKey: [...stockPurchasesQuery.queryKey, id],
    queryFn: ({ signal }) => apiRequest((options) => getStockPurchase({ path: { id }, ...options }), failures, signal),
    staleTime: pageQueryRefresh.staleTime,
  });
}

export function saveStockPurchase(body: SaveStockPurchaseBody) {
  return submitInventoryOperation("/stock-purchases", body, (headers) =>
    apiRequest((options) => postStockPurchase({ body, headers, ...options }), failures),
  );
}
