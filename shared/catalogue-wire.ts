import * as z from "zod";
import {
  containers,
  maxAlcoholFreeAbv,
  maxPourMl,
  maxProductDescriptionLength,
  maxProductImageUrlLength,
  maxPhotoBytes,
  maxProductTagLength,
  maxProductTags,
  maxProductUrlLength,
  productKinds,
  shelves,
} from "./catalogue";
import { integerSchema, recordIdSchema, textSchema, wholeNumberSchema } from "./http-values";
import { quantitySchema, signedQuantitySchema } from "./ledger-wire";
import { priceSchema, maxPriceMinor } from "./price-wire";

const kindSchema = z.enum(productKinds);
const shelfSchema = z.enum(shelves);
const containerSchema = z.enum(containers);
const volumeSchema = wholeNumberSchema(1, maxPriceMinor);
const alcoholSchema = z.number().refine((value) => /^\d+(\.\d{1,2})?$/.test(String(value)) && value <= 100);
const singleLine = (limit: number) => textSchema(limit).refine((value) => !/[\r\n]/.test(value));

export const photoSchema = z
  .string()
  .max(32 + 4 * Math.ceil(maxPhotoBytes / 3))
  .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/);
export const photoImportSchema = z.object({ url: textSchema(maxProductImageUrlLength) });
export const photoPreviewSchema = z.object({ photo: photoSchema });

export const productBodySchema = z
  .object({
    name: textSchema(160),
    description: textSchema(maxProductDescriptionLength).nullish(),
    kind: kindSchema,
    container: containerSchema.nullish(),
    shelf: shelfSchema.nullish(),
    volumeMl: volumeSchema.nullable().default(null),
    alcoholByVolume: alcoholSchema.nullable().default(null),
    imageUrl: z.null().optional().describe("Clear the current photo. Omit to keep it or supply photo to replace it."),
    photo: photoSchema.optional(),
    previousImageUrl: z.string().nullish(),
    productUrl: textSchema(maxProductUrlLength).nullish(),
    purchasePriceMinor: quantitySchema.optional(),
    minLevel: quantitySchema.nullable().default(null),
    parLevel: quantitySchema.nullable().default(null),
    pourMl: wholeNumberSchema(1, maxPourMl).nullish(),
    barcodes: z
      .array(singleLine(128))
      .max(100)
      .refine((values) => new Set(values).size === values.length, "Ange varje streckkod bara en gång."),
    tags: z.array(singleLine(maxProductTagLength)).max(maxProductTags).optional(),
    initialPrice: priceSchema.nullable().default(null),
    confirmDuplicateName: z.boolean().default(false),
  })
  .refine(({ kind, container }) => kind !== "unit" || container != null, { error: "Ange förpackning.", path: ["container"] })
  .refine(({ kind, shelf }) => (kind === "unit" ? shelf != null : shelf == null), {
    error: "Ange ett giltigt hyllplan för produkttypen.",
    path: ["shelf"],
  })
  .refine(({ kind, volumeMl }) => kind !== "liquor" || volumeMl !== null, { error: "Ange flaskans volym.", path: ["volumeMl"] })
  .refine(({ shelf, alcoholByVolume }) => shelf !== "alcohol-free" || (alcoholByVolume !== null && alcoholByVolume <= maxAlcoholFreeAbv), {
    error: "Ange en alkoholhalt på högst 0,5 % för hyllan Alkoholfritt.",
    path: ["alcoholByVolume"],
  })
  .refine(({ parLevel, minLevel }) => parLevel === null || minLevel === null || parLevel >= minLevel, {
    error: "Ange en fyllnadsnivå som är minst lika hög som miniminivån.",
    path: ["parLevel"],
  });

export const productUrlSchema = z
  .string()
  .transform((value) => URL.parse(value))
  .refine(
    (url) => Boolean(url && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password),
    "Ange en giltig produktlänk med HTTPS eller HTTP.",
  )
  .transform((url) => url!.href);
export const productStatusSchema = z.object({ active: z.boolean() });

export const productDetailsSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  kind: kindSchema,
  shelf: shelfSchema.nullable(),
  container: containerSchema.nullable(),
  volumeMl: integerSchema.nullable(),
  alcoholByVolume: z.number().nullable(),
  imageUrl: z.string().nullable(),
  productUrl: z.string().nullable(),
  purchasePriceMinor: integerSchema.nullable(),
  minLevel: integerSchema.nullable(),
  parLevel: integerSchema.nullable(),
  pourMl: integerSchema.nullable(),
  barcodes: z.array(z.string()),
  tags: z.array(z.string()),
});
export const productSchema = z.object({
  ...productDetailsSchema.shape,
  id: recordIdSchema,
  active: z.boolean(),
  currentPriceMinor: integerSchema.nullable(),
  expectedStock: signedQuantitySchema.nullable(),
  hasCurrentSellingPrice: z.boolean(),
  canRemove: z.boolean(),
});
export const productListSchema = z.object({ products: z.array(productSchema), today: z.string() });
export const catalogueChangeValueSchema = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).nullable();
const catalogueChangeFieldSchema = z.enum([...Object.keys(productDetailsSchema.shape), "active", "removedAt"] as Array<
  keyof typeof productDetailsSchema.shape | "active" | "removedAt"
>);
export const catalogueChangeFieldsSchema = z.partialRecord(
  catalogueChangeFieldSchema,
  z.object({
    before: catalogueChangeValueSchema,
    after: catalogueChangeValueSchema,
  }),
);
export const catalogueChangeSchema = z.object({
  id: recordIdSchema,
  action: z.enum(["register", "edit", "activate", "deactivate", "purchase-price", "remove"]),
  recordedAt: z.string(),
  recordedBy: z.string().nullable(),
  fields: catalogueChangeFieldsSchema.nullable().optional(),
});
export const catalogueChangeListSchema = z.array(catalogueChangeSchema);
export const fridgeDrinkSchema = z.object({
  ...productSchema.pick({
    id: true,
    name: true,
    description: true,
    productUrl: true,
    currentPriceMinor: true,
    volumeMl: true,
    alcoholByVolume: true,
    imageUrl: true,
    tags: true,
  }).shape,
  reportedEmpty: z.boolean(),
  heartCount: quantitySchema,
  hearted: z.boolean(),
  availability: z.enum(["In stock", "Low stock", "Sold out"]),
  shelf: shelfSchema,
  container: containerSchema,
});
export const fridgeListSchema = z.array(fridgeDrinkSchema);
export const barcodeSuggestionSchema = z.object({
  ...productDetailsSchema.pick({ volumeMl: true, alcoholByVolume: true, imageUrl: true, container: true, shelf: true }).shape,
  name: z.string().nullable(),
});
export const barcodeResultSchema = z.object({ product: barcodeSuggestionSchema.nullable() });
export const productTagListSchema = z.array(z.string());
export const productStatusResultSchema = z.object({ id: recordIdSchema, active: z.boolean() });
