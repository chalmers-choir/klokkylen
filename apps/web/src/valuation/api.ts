import { valuationSchema } from "@klokkylen/contracts/public-wire";
import { queryOptions } from "@tanstack/react-query";
import { pageQueryRefresh } from "~/api/page-query";
import { checkedRequest } from "~/api/request";

export const valuationQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["valuation"],
  queryFn: ({ signal }) => checkedRequest(valuationSchema, "/valuation", "Det gick inte att läsa in lagervärdet.", { signal }),
});
