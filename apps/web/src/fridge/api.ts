import { fridgeListSchema } from "@klokkylen/contracts/catalogue-wire";
import type { WireSchema } from "@klokkylen/contracts/http-values";
import { queryOptions } from "@tanstack/react-query";
import { checkedRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export function fridgeRequest<S extends WireSchema>(schema: S, path: string, init?: RequestInit) {
  return checkedRequest(schema, "/products/fridge" + path, "Det gick inte att nå kylen. Försök igen.", init);
}

export const fridgeQuery = queryOptions({
  queryKey: ["fridge"],
  queryFn: ({ signal }) => fridgeRequest(fridgeListSchema, "", { signal }),
  ...pageQueryRefresh,
});

export async function findFridgeDrink(barcode: string, signal: AbortSignal) {
  if (barcode.length > 128 || /[\r\n\0]/.test(barcode)) return undefined;
  const query = new URLSearchParams({ barcode });
  const [drink] = await fridgeRequest(fridgeListSchema, `?${query}`, { signal });
  return drink;
}
