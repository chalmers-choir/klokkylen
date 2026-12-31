import { queryOptions } from "@tanstack/react-query";
import type { SaveProductPriceData, CreateProductData, UpdateProductData } from "~/api/generated";
import {
  createProduct,
  importProductPhoto,
  listProductChanges,
  listProductPrices,
  listProducts,
  listProductTags,
  lookupBarcode,
  removeProduct,
  saveProductPrice,
  setProductStatus,
  updateProduct,
} from "~/api/generated";
import { pageQueryRefresh } from "~/api/page-query";
import { apiRequest } from "~/api/request";
import { submitInventoryOperation } from "~/inventory/operation";

const fallback = "Det gick inte att nå produktkatalogen. Försök igen.";

/** Registers a product, keeping the operation key until the result is known. */
export function registerProduct(body: CreateProductData["body"]) {
  return submitInventoryOperation("product-registration", body, (headers) =>
    apiRequest((options) => createProduct({ body, headers, ...options }), fallback),
  );
}

export function saveProductDetails(id: string, body: UpdateProductData["body"]) {
  return apiRequest((options) => updateProduct({ path: { id }, body, ...options }), fallback);
}

export function saveProductStatus(id: string, active: boolean) {
  return apiRequest((options) => setProductStatus({ path: { id }, body: { active }, ...options }), fallback);
}

export function deleteProduct(id: string) {
  return apiRequest((options) => removeProduct({ path: { id }, ...options }), fallback);
}

export function savePrice(productId: string, body: SaveProductPriceData["body"]) {
  return submitInventoryOperation(`price/${productId}/prices`, body, (headers) =>
    apiRequest((options) => saveProductPrice({ path: { id: productId }, body, headers, ...options }), fallback),
  );
}

export const productsQuery = queryOptions({
  queryKey: ["products"],
  queryFn: ({ signal }) => apiRequest((options) => listProducts(options), fallback, signal),
  staleTime: pageQueryRefresh.staleTime,
  refetchOnWindowFocus: "always",
});

export function productSearchQuery(term: string) {
  return queryOptions({
    queryKey: [...productsQuery.queryKey, { term }],
    queryFn: ({ signal }) => apiRequest((options) => listProducts({ query: { q: term }, ...options }), fallback, signal),
    ...pageQueryRefresh,
    enabled: Boolean(term),
  });
}

export const productTagsQuery = queryOptions({
  queryKey: ["product-tags"],
  queryFn: ({ signal }) => apiRequest((options) => listProductTags(options), fallback, signal),
  staleTime: 60_000,
});

export function sellingPricesQuery(productId: string) {
  return queryOptions({
    queryKey: ["selling-prices", productId],
    queryFn: ({ signal }) =>
      apiRequest(
        (options) => listProductPrices({ path: { id: productId }, ...options }),
        "Det gick inte att läsa försäljningspriserna. Försök igen.",
        signal,
      ),
  });
}

export function catalogueChangesQuery(productId: string) {
  return queryOptions({
    queryKey: ["catalogue-changes", productId],
    queryFn: ({ signal }) => apiRequest((options) => listProductChanges({ path: { id: productId }, ...options }), fallback, signal),
  });
}

export function barcodeLookupQuery(barcode: string) {
  return queryOptions({
    queryKey: ["barcode-lookup", barcode],
    queryFn: ({ signal }) => apiRequest((options) => lookupBarcode({ path: { barcode }, ...options }), fallback, signal),
    retry: false,
    staleTime: Infinity,
  });
}

export async function fetchPhoto(url: string) {
  const { photo } = await apiRequest((options) => importProductPhoto({ body: { url }, ...options }), "Det gick inte att hämta bilden.");
  return photo;
}
