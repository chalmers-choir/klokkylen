import {
  barcodeResultSchema,
  catalogueChangeListSchema,
  productListSchema,
  productTagListSchema,
} from "@klokkylen/contracts/catalogue-wire";
import { savedIdSchema, type WireSchema } from "@klokkylen/contracts/http-values";
import { priceEntryListSchema } from "@klokkylen/contracts/price-wire";
import { queryOptions } from "@tanstack/react-query";
import { checkedRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export { jsonRequest } from "~/shared/api";

export function catalogueRequest<S extends WireSchema>(schema: S, path: string, init?: RequestInit) {
  return checkedRequest(schema, "/products" + path, "Det gick inte att nå produktkatalogen. Försök igen.", init);
}

export function saveCatalogueProduct(path: string, init: RequestInit) {
  return catalogueRequest(savedIdSchema, path, init);
}

export const productsQuery = queryOptions({
  queryKey: ["products"],
  queryFn: ({ signal }) => catalogueRequest(productListSchema, "", { signal }),
  staleTime: pageQueryRefresh.staleTime,
  refetchOnWindowFocus: "always",
});

export function productSearchQuery(term: string) {
  return queryOptions({
    queryKey: [...productsQuery.queryKey, { term }],
    queryFn: ({ signal }) => catalogueRequest(productListSchema, "?q=" + encodeURIComponent(term), { signal }),
    ...pageQueryRefresh,
    enabled: Boolean(term),
  });
}

export const productTagsQuery = queryOptions({
  queryKey: ["product-tags"],
  queryFn: ({ signal }) => catalogueRequest(productTagListSchema, "/tags", { signal }),
  staleTime: 60_000,
});

export function sellingPricesQuery(productId: string) {
  return queryOptions({
    queryKey: ["selling-prices", productId],
    queryFn: ({ signal }) =>
      checkedRequest(priceEntryListSchema, `/products/${productId}/prices`, "Det gick inte att läsa försäljningspriserna. Försök igen.", {
        signal,
      }),
  });
}

export function catalogueChangesQuery(productId: string) {
  return queryOptions({
    queryKey: ["catalogue-changes", productId],
    queryFn: ({ signal }) => catalogueRequest(catalogueChangeListSchema, `/${productId}/changes`, { signal }),
  });
}

export function barcodeLookupQuery(barcode: string) {
  return queryOptions({
    queryKey: ["barcode-lookup", barcode],
    queryFn: ({ signal }) => catalogueRequest(barcodeResultSchema, `/barcode-lookup/${barcode}`, { signal }),
    retry: false,
    staleTime: Infinity,
  });
}
