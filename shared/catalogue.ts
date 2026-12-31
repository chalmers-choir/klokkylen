import type * as z from "zod";
import type {
  productDetailsSchema,
  productSchema,
  catalogueChangeValueSchema,
  catalogueChangeFieldsSchema,
  catalogueChangeSchema,
  productListSchema,
  fridgeDrinkSchema,
  barcodeSuggestionSchema,
} from "./catalogue-wire";
import type { priceSchema, priceEntrySchema } from "./price-wire";
export const productKinds = ["unit", "liquor"] as const;
export const maxAlcoholFreeAbv = 0.5;
export const shelves = ["beer", "cider-seltzer", "alcohol-free", "other"] as const;
export const containers = ["can", "bottle"] as const;
export const maxPhotoBytes = 250_000;
export const maxPhotoEdge = 1024;
export const maxPhotoSourceBytes = 10 * 1024 * 1024;
export const maxPhotoSourcePixels = 32_000_000;
export const photoPath = "/api/products/fridge/";
export const maxProductImageUrlLength = 4096;
export const maxProductUrlLength = 4096;
export const maxProductDescriptionLength = 500;
export const maxProductTagLength = 80;
export const maxProductTags = 100;
export const defaultLiquorSellingPriceMinor = 2000;
/** Millilitres in one shot of a liquor product until its shot size is changed. */
export const defaultPourMl = 40;
export const maxPourMl = 1000;

export function productTagKey(name: string) {
  return name.trim().normalize().toLowerCase();
}

export type ProductDetails = z.output<typeof productDetailsSchema>;

export const openFoodFactsImagePrefix = "https://images.openfoodfacts.org/images/products/";

export type Product = z.output<typeof productSchema>;

export type Price = z.output<typeof priceSchema>;

export type CatalogueField = keyof ProductDetails | "active" | "removedAt";
export type CatalogueFieldValue = z.output<typeof catalogueChangeValueSchema>;
export type CatalogueFieldsChanged = z.output<typeof catalogueChangeFieldsSchema>;

export type CatalogueChange = z.output<typeof catalogueChangeSchema>;

/** A saved price record: per unit for unit drinks, per shot for liquor. A voided price no longer applies. */
export type PriceEntry = z.output<typeof priceEntrySchema>;

export type ProductList = z.output<typeof productListSchema>;

export function stockAvailability(quantity: number) {
  if (quantity >= 4) return "In stock";
  return quantity > 0 ? "Low stock" : "Sold out";
}

export type FridgeDrink = z.output<typeof fridgeDrinkSchema>;

/** Product fields suggested by Open Food Facts for a scanned barcode. Any of them may be unknown. */
export type BarcodeSuggestion = z.output<typeof barcodeSuggestionSchema>;
