import { valuationSchema } from "@klokkylen/contracts/public-wire";
import { queryOptions } from "@tanstack/react-query";
import { checkedRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export const valuationQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["valuation"],
  queryFn: ({ signal }) => checkedRequest(valuationSchema, "/valuation", "Det gick inte att läsa in lagervärdet.", { signal }),
});
