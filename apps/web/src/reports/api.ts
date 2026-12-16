import { queryOptions } from "@tanstack/react-query";
import { savedIdSchema } from "@klokkylen/contracts/http-values";
import { pendingReportsSchema } from "@klokkylen/contracts/public-wire";
import { checkedRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { pageQueryRefresh } from "~/shared/page-query";

export const pendingReportsQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["empty-reports"],
  queryFn: ({ signal }) =>
    checkedRequest(pendingReportsSchema, "/reports", "Det gick inte att nå rapporterna. Försök igen.", { signal }),
});

export type Resolution = { decision: "confirmed" } | { decision: "denied"; quantity: number };

export function resolveReport(id: string, resolution: Resolution) {
  const path = `/reports/${encodeURIComponent(id)}/resolution`;
  return submitInventoryOperation(path, resolution, (request) =>
    checkedRequest(savedIdSchema, path, "Det gick inte att spara inventeringen. Försök igen.", request));
}
