import { queryOptions } from "@tanstack/react-query";
import { listFridgeDrinks, reportDrinkEmpty, setDrinkHeart } from "~/api/generated";
import { pageQueryRefresh } from "~/api/page-query";
import { apiRequest } from "~/api/request";

const fallback = "Det gick inte att nå kylen. Försök igen.";

export const fridgeQuery = queryOptions({
  queryKey: ["fridge"],
  queryFn: ({ signal }) => apiRequest((options) => listFridgeDrinks(options), fallback, signal),
  ...pageQueryRefresh,
});

export async function findFridgeDrink(barcode: string, signal: AbortSignal) {
  if (barcode.length > 128 || /[\r\n\0]/.test(barcode)) return undefined;
  const [drink] = await apiRequest((options) => listFridgeDrinks({ query: { barcode }, ...options }), fallback, signal);
  return drink;
}

export function saveHeart(id: string, hearted: boolean) {
  return apiRequest((options) => setDrinkHeart({ path: { id }, body: { hearted }, ...options }), fallback);
}

export function saveEmptyReport(id: string) {
  return apiRequest((options) => reportDrinkEmpty({ path: { id }, ...options }), fallback);
}
