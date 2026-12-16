import type { HistoryRange } from "@klokkylen/contracts/history";
import { historySchema } from "@klokkylen/contracts/public-wire";
import { queryOptions } from "@tanstack/react-query";
import { checkedRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export const historyQueryKey = ["history"] as const;

export function inventoryHistoryQuery(range: HistoryRange) {
  return queryOptions({
    queryKey: [...historyQueryKey, "inventory", range],
    ...pageQueryRefresh,
    queryFn: ({ signal }) =>
      checkedRequest(historySchema, `/history?range=${range}`, "Det gick inte att läsa in lagerhistoriken.", { signal }),
  });
}
