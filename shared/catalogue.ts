import type { InferOutput } from "valibot";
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

export type ProductDetails = InferOutput<typeof productDetailsSchema>;

export const openFoodFactsImagePrefix = "https://images.openfoodfacts.org/images/products/";

export type Product = InferOutput<typeof productSchema>;

export type Price = InferOutput<typeof priceSchema>;

export type CatalogueField = keyof ProductDetails | "active" | "removedAt";
export type CatalogueFieldValue = InferOutput<typeof catalogueChangeValueSchema>;
export type CatalogueFieldsChanged = InferOutput<typeof catalogueChangeFieldsSchema>;

export type CatalogueChange = InferOutput<typeof catalogueChangeSchema>;

/** A saved price record: per unit for unit drinks, per shot for liquor. A voided price no longer applies. */
export type PriceEntry = InferOutput<typeof priceEntrySchema>;

export type ProductList = InferOutput<typeof productListSchema>;

export function stockAvailability(quantity: number) {
  if (quantity >= 4) return "In stock";
  return quantity > 0 ? "Low stock" : "Sold out";
}

export type FridgeDrink = InferOutput<typeof fridgeDrinkSchema>;

/** Product fields suggested by Open Food Facts for a scanned barcode. Any of them may be unknown. */
export type BarcodeSuggestion = InferOutput<typeof barcodeSuggestionSchema>;
