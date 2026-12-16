export const productKinds = ["unit", "liquor"] as const;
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

export type ProductDetails = {
  name: string;
  description: string | null;
  kind: (typeof productKinds)[number];
  shelf: (typeof shelves)[number] | null;
  container: (typeof containers)[number] | null;
  volumeMl: number | null;
  alcoholByVolume: number | null;
  imageUrl: string | null;
  productUrl: string | null;
  /** Catalogue default for a future stock purchase, in SEK minor units per container excluding pant. */
  purchasePriceMinor: number | null;
  /** Units at or below which a unit drink is listed in Att köpa. */
  minLevel: number | null;
  /** Units to restock up to; Att köpa suggests par minus balance. */
  parLevel: number | null;
  /** Millilitres in one shot of a liquor product, which has a price per shot. Null for unit drinks. */
  pourMl: number | null;
  barcodes: string[];
  tags: string[];
};

export const openFoodFactsImagePrefix = "https://images.openfoodfacts.org/images/products/";

export type Product = ProductDetails & {
  id: string;
  active: boolean;
  currentPriceMinor: number | null;
  expectedStock: number | null;
  hasCurrentSellingPrice: boolean;
  canRemove: boolean;
};

export type Price = {
  amountMinor: number;
  effectiveDate: string;
};

export type CatalogueField = keyof ProductDetails | "active" | "removedAt";
export type CatalogueFieldValue = string | number | boolean | string[] | null;
export type CatalogueFieldsChanged = Partial<Record<CatalogueField, { before: CatalogueFieldValue; after: CatalogueFieldValue }>>;

export type CatalogueChange = {
  id: string;
  action: "register" | "edit" | "activate" | "deactivate" | "purchase-price" | "remove";
  recordedAt: string;
  recordedBy: string | null;
  fields: CatalogueFieldsChanged | null;
};

/** A saved price record: per unit for unit drinks, per shot for liquor. A voided price no longer applies. */
export type PriceEntry = Price & {
  /** The record ID, which the generic void takes. */
  id: string;
  status: "saved" | "void";
  savedAt: string;
  savedBy: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
};

export type ProductList = { products: Product[]; today: string };

export function stockAvailability(quantity: number) {
  if (quantity >= 4) return "In stock";
  return quantity > 0 ? "Low stock" : "Sold out";
}

export type FridgeDrink = Pick<Product, "id" | "name" | "description" | "productUrl" | "currentPriceMinor" | "volumeMl" | "alcoholByVolume" | "imageUrl" | "tags"> & {
  reportedEmpty: boolean;
  heartCount: number;
  hearted: boolean;
  availability: ReturnType<typeof stockAvailability>;
  shelf: NonNullable<Product["shelf"]>;
  container: NonNullable<Product["container"]>;
};

/** Product fields suggested by Open Food Facts for a scanned barcode. Any of them may be unknown. */
export type BarcodeSuggestion = Pick<ProductDetails, "volumeMl" | "alcoholByVolume" | "imageUrl" | "container" | "shelf"> & {
  name: string | null;
};
