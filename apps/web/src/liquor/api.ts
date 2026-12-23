import type { BottleActionBody, BottleActionKind, LiquorErrorCode } from "@klokkylen/contracts/liquor";
import { queryOptions } from "@tanstack/react-query";
import { emptyBottle, getLiquorProduct, listLiquorProducts, openBottle } from "~/api/generated";
import { apiRequest } from "~/api/request";
import { submitInventoryOperation } from "~/inventory/operation";

const failures = {
  fallback: "Det gick inte att nå spritlagret. Försök igen.",
  invalid: "Det gick inte att läsa spritlagret. Försök igen.",
  messages: {
    OPERATION_KEY_CONFLICT: "Försöket matchar en tidigare begäran. Läs in Sprit igen innan du försöker på nytt.",
    INVALID_INPUT: "Kontrollera tiden och försök igen.",
    NOT_FOUND: "Flaskan eller spritprodukten finns inte.",
    BOTTLE_ALREADY_OPENED: "Flaskan är redan öppnad.",
    BOTTLE_EMPTY: "Flaskan är tom vid den tiden.",
    FUTURE_EFFECTIVE_TIME: "Tiden kan vara högst fem minuter fram i tiden.",
    REASON_REQUIRED: "Ange en anledning när tiden är mer än 7 dagar bakåt.",
  } satisfies Partial<Record<LiquorErrorCode, string>>,
};

export const liquorProductsQuery = queryOptions({
  staleTime: 30_000,
  queryKey: ["liquor"],
  queryFn: ({ signal }) => apiRequest((options) => listLiquorProducts(options), failures, signal),
});

export function liquorBottlesQuery(productId: string) {
  return queryOptions({
    queryKey: [...liquorProductsQuery.queryKey, productId],
    queryFn: ({ signal }) => apiRequest((options) => getLiquorProduct({ path: { productId }, ...options }), failures, signal),
    staleTime: 30_000,
  });
}

/** Saves Öppna or Töm for a bottle, keeping the operation key until the result is known. */
export function saveBottleAction(bottleId: string, kind: BottleActionKind, body: BottleActionBody) {
  const [action, save] = kind === "bottle-opening" ? (["opening", openBottle] as const) : (["emptying", emptyBottle] as const);
  return submitInventoryOperation(`/liquor/bottles/${bottleId}/${action}`, body, (headers) =>
    apiRequest((options) => save({ path: { id: bottleId }, body, headers, ...options }), failures),
  );
}
