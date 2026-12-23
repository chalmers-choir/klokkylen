import type { HistoryRange } from "@klokkylen/contracts/history";
import { queryOptions } from "@tanstack/react-query";
import { getHistory } from "~/api/generated";
import { pageQueryRefresh } from "~/api/page-query";
import { apiRequest } from "~/api/request";

export const historyQueryKey = ["history"] as const;

export function inventoryHistoryQuery(range: HistoryRange) {
  return queryOptions({
    queryKey: [...historyQueryKey, "inventory", range],
    ...pageQueryRefresh,
    queryFn: ({ signal }) =>
      apiRequest((options) => getHistory({ query: { range }, ...options }), "Det gick inte att läsa in lagerhistoriken.", signal),
  });
}
