import { archiveWish, submitWish } from "~/api/generated";
import { apiRequest } from "~/api/request";

const fallback = "Det gick inte att nå önskemålen. Försök igen.";

export function saveWish(productUrl: string) {
  return apiRequest((options) => submitWish({ body: { productUrl }, ...options }), fallback);
}

export function archiveWishGroup(id: string) {
  return apiRequest((options) => archiveWish({ path: { id }, ...options }), fallback);
}
