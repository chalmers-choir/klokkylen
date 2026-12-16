import { shoppingListSchema } from "@klokkylen/contracts/public-wire";
import { queryOptions } from "@tanstack/react-query";
import { checkedRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export const shoppingListQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["shopping-list"],
  queryFn: ({ signal }) =>
    checkedRequest(shoppingListSchema, "/shopping-list", "Det gick inte att läsa in Att köpa. Försök igen.", { signal }),
});
