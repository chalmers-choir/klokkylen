import type { SaveStockCountBody, StockCountErrorCode } from "@klokkylen/contracts/stock-counts";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import {
  getStockCount,
  listCountableBottles,
  listExpectedBottles,
  listExpectedStock,
  listStockCounts,
  saveStockCount as postStockCount,
} from "~/api/generated";
import { listPage, listPaging, pageQueryRefresh } from "~/api/page-query";
import { apiRequest } from "~/api/request";
import { submitInventoryOperation } from "~/inventory/operation";

const failures = {
  fallback: "Det gick inte att nå inventeringarna. Försök igen.",
  invalid: "Det gick inte att läsa inventeringens uppgifter. Försök igen.",
  messages: {
    OPERATION_KEY_CONFLICT: "Sparförsöket matchar en tidigare begäran. Kontrollera inventeringen innan du försöker igen.",
    INVALID_INPUT: "Kontrollera inventeringens uppgifter och försök igen.",
    NOT_FOUND: "Inventeringen eller drycken finns inte.",
    ZERO_CHECK_REQUIRED: "Fler drycker behöver nollinventeras. Kontrollera granskningen igen.",
    FUTURE_EFFECTIVE_TIME: "Inventeringstiden kan vara högst fem minuter fram i tiden.",
    REASON_REQUIRED: "Ange en anledning när inventeringstiden är mer än 7 dagar bakåt i tiden.",
    RECORD_ALREADY_VOID: "Inventeringen är redan makulerad.",
  } satisfies Partial<Record<StockCountErrorCode, string>>,
};

/** Stock counts, newest first, a page at a time. */
export const stockCountsQuery = infiniteQueryOptions({
  ...pageQueryRefresh,
  ...listPaging,
  queryKey: ["stock-counts"],
  queryFn: ({ signal, pageParam }) =>
    apiRequest((options) => listStockCounts({ query: listPage(pageParam), ...options }), failures, signal),
});

export function stockCountQuery(id: string) {
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, id],
    queryFn: ({ signal }) => apiRequest((options) => getStockCount({ path: { id }, ...options }), failures, signal),
    staleTime: pageQueryRefresh.staleTime,
  });
}

/** Expected stock of every drink at the count's time, or now. Read only by the Count review, after counting. */
export function expectedStockQuery(at: string | undefined) {
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, "expected", at ?? "now"],
    queryFn: ({ signal }) => apiRequest((options) => listExpectedStock({ query: { at }, ...options }), failures, signal),
    staleTime: 0,
    retry: false,
  });
}

export function saveStockCount(body: SaveStockCountBody) {
  return submitInventoryOperation("/stock-counts", body, (headers) =>
    apiRequest((options) => postStockCount({ body, headers, ...options }), failures),
  );
}

export function countableBottlesQuery(at: string | undefined) {
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, "bottles", at ?? "now"],
    queryFn: ({ signal }) => apiRequest((options) => listCountableBottles({ query: { at }, ...options }), failures, signal),
    staleTime: 0,
  });
}

export function expectedBottlesQuery(at: string | undefined, view: "count" | "write-off" = "count") {
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, "expected-bottles", at ?? "now", view],
    queryFn: ({ signal }) =>
      apiRequest(
        (options) => listExpectedBottles({ query: { at, view: view === "write-off" ? view : undefined }, ...options }),
        failures,
        signal,
      ),
    staleTime: 0,
    retry: false,
  });
}
