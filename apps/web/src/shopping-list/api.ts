import { queryOptions } from "@tanstack/react-query";
import { getShoppingList } from "~/api/generated";
import { pageQueryRefresh } from "~/api/page-query";
import { apiRequest } from "~/api/request";

export const shoppingListQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["shopping-list"],
  queryFn: ({ signal }) => apiRequest((options) => getShoppingList(options), "Det gick inte att läsa in Att köpa. Försök igen.", signal),
});
