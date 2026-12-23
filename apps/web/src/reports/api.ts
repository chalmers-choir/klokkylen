import { queryOptions } from "@tanstack/react-query";
import { listEmptyReports, resolveEmptyReport, type ResolveEmptyReportData } from "~/api/generated";
import { pageQueryRefresh } from "~/api/page-query";
import { apiRequest } from "~/api/request";
import { submitInventoryOperation } from "~/inventory/operation";

export const pendingReportsQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["empty-reports"],
  queryFn: ({ signal }) => apiRequest((options) => listEmptyReports(options), "Det gick inte att nå rapporterna. Försök igen.", signal),
});

export type Resolution = ResolveEmptyReportData["body"];

export function resolveReport(id: string, resolution: Resolution) {
  return submitInventoryOperation(`/reports/${id}/resolution`, resolution, (headers) =>
    apiRequest(
      (options) => resolveEmptyReport({ path: { id }, body: resolution, headers, ...options }),
      "Det gick inte att spara inventeringen. Försök igen.",
    ),
  );
}
