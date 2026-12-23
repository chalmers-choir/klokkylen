import { queryOptions } from "@tanstack/react-query";
import { getValuation } from "~/api/generated";
import { pageQueryRefresh } from "~/api/page-query";
import { apiRequest } from "~/api/request";

export const valuationQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["valuation"],
  queryFn: ({ signal }) => apiRequest((options) => getValuation(options), "Det gick inte att läsa in lagervärdet.", signal),
});
