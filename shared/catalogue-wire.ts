import * as v from "valibot";
import {
  containers,
  maxAlcoholFreeAbv,
  maxPourMl,
  maxProductDescriptionLength,
  maxProductImageUrlLength,
  maxProductTagLength,
  maxProductTags,
  maxProductUrlLength,
  productKinds,
  shelves,
} from "./catalogue";
import { integerSchema, recordIdSchema, textSchema, wholeNumberSchema } from "./http-values";
import { quantitySchema, signedQuantitySchema } from "./ledger-wire";
import { priceSchema, maxPriceMinor } from "./price-wire";

const kindSchema = v.picklist(productKinds);
const shelfSchema = v.picklist(shelves);
const containerSchema = v.picklist(containers);
const volumeSchema = wholeNumberSchema(1, maxPriceMinor);
const alcoholSchema = v.pipe(
  v.number(),
  v.check((value) => /^\d+(\.\d{1,2})?$/.test(String(value)) && value <= 100),
);
const singleLine = (limit: number) =>
  v.pipe(
    textSchema(limit),
    v.check((value) => !/[\r\n]/.test(value)),
  );

export const productBodySchema = v.pipe(
  v.object({
    name: textSchema(160),
    description: v.nullish(textSchema(maxProductDescriptionLength)),
    kind: kindSchema,
    container: v.nullish(containerSchema),
    shelf: v.nullish(shelfSchema),
    volumeMl: v.nullish(volumeSchema, null),
    alcoholByVolume: v.nullish(alcoholSchema, null),
    imageUrl: v.nullish(v.string()),
    productUrl: v.nullish(textSchema(maxProductUrlLength)),
    purchasePriceMinor: v.optional(quantitySchema),
    minLevel: v.nullish(quantitySchema, null),
    parLevel: v.nullish(quantitySchema, null),
    pourMl: v.nullish(wholeNumberSchema(1, maxPourMl)),
    barcodes: v.pipe(
      v.array(singleLine(128)),
      v.maxLength(100),
      v.check((values) => new Set(values).size === values.length, "Ange varje streckkod bara en gång."),
    ),
    tags: v.optional(v.pipe(v.array(singleLine(maxProductTagLength)), v.maxLength(maxProductTags))),
    initialPrice: v.nullish(priceSchema, null),
    confirmDuplicateName: v.optional(v.boolean(), false),
  }),
  v.forward(
    v.check(({ kind, container }) => kind !== "unit" || container != null, "Ange förpackning."),
    ["container"],
  ),
  v.forward(
    v.check(({ kind, shelf }) => (kind === "unit" ? shelf != null : shelf == null), "Ange ett giltigt hyllplan för produkttypen."),
    ["shelf"],
  ),
  v.forward(
    v.check(({ kind, volumeMl }) => kind !== "liquor" || volumeMl !== null, "Ange flaskans volym."),
    ["volumeMl"],
  ),
  v.forward(
    v.check(
      ({ shelf, alcoholByVolume }) => shelf !== "alcohol-free" || (alcoholByVolume !== null && alcoholByVolume <= maxAlcoholFreeAbv),
      "Ange en alkoholhalt på högst 0,5 % för hyllan Alkoholfritt.",
    ),
    ["alcoholByVolume"],
  ),
  v.forward(
    v.check(
      ({ parLevel, minLevel }) => parLevel === null || minLevel === null || parLevel >= minLevel,
      "Ange en fyllnadsnivå som är minst lika hög som miniminivån.",
    ),
    ["parLevel"],
  ),
);

export const productImageSchema = v.pipe(
  textSchema(maxProductImageUrlLength),
  v.transform((value) => URL.parse(value)),
  v.check((url) => Boolean(url?.protocol === "https:" && !url.username && !url.password), "Ange en direktlänk till en bild med HTTPS."),
  v.transform((url) => url!.href),
);
export const productUrlSchema = v.pipe(
  v.string(),
  v.transform((value) => URL.parse(value)),
  v.check(
    (url) => Boolean(url && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password),
    "Ange en giltig produktlänk med HTTPS eller HTTP.",
  ),
  v.transform((url) => url!.href),
);
export const productStatusSchema = v.object({ active: v.boolean() });

export const productDetailsSchema = v.object({
  name: v.string(),
  description: v.nullable(v.string()),
  kind: kindSchema,
  shelf: v.nullable(shelfSchema),
  container: v.nullable(containerSchema),
  volumeMl: v.nullable(integerSchema),
  alcoholByVolume: v.nullable(v.number()),
  imageUrl: v.nullable(v.string()),
  productUrl: v.nullable(v.string()),
  purchasePriceMinor: v.nullable(integerSchema),
  minLevel: v.nullable(integerSchema),
  parLevel: v.nullable(integerSchema),
  pourMl: v.nullable(integerSchema),
  barcodes: v.array(v.string()),
  tags: v.array(v.string()),
});
export const productSchema = v.object({
  ...productDetailsSchema.entries,
  id: recordIdSchema,
  active: v.boolean(),
  currentPriceMinor: v.nullable(integerSchema),
  expectedStock: v.nullable(signedQuantitySchema),
  hasCurrentSellingPrice: v.boolean(),
  canRemove: v.boolean(),
});
export const productListSchema = v.object({ products: v.array(productSchema), today: v.string() });
export const catalogueChangeValueSchema = v.nullable(v.union([v.string(), v.number(), v.boolean(), v.array(v.string())]));
const catalogueChangeFieldSchema = v.picklist([...Object.keys(productDetailsSchema.entries), "active", "removedAt"] as Array<
  keyof typeof productDetailsSchema.entries | "active" | "removedAt"
>);
export const catalogueChangeFieldsSchema = v.record(
  catalogueChangeFieldSchema,
  v.object({
    before: catalogueChangeValueSchema,
    after: catalogueChangeValueSchema,
  }),
);
export const catalogueChangeSchema = v.object({
  id: recordIdSchema,
  action: v.picklist(["register", "edit", "activate", "deactivate", "purchase-price", "remove"]),
  recordedAt: v.string(),
  recordedBy: v.nullable(v.string()),
  fields: v.optional(v.nullable(catalogueChangeFieldsSchema)),
});
export const catalogueChangeListSchema = v.array(catalogueChangeSchema);
export const fridgeDrinkSchema = v.object({
  ...v.pick(productSchema, [
    "id",
    "name",
    "description",
    "productUrl",
    "currentPriceMinor",
    "volumeMl",
    "alcoholByVolume",
    "imageUrl",
    "tags",
  ]).entries,
  reportedEmpty: v.boolean(),
  heartCount: quantitySchema,
  hearted: v.boolean(),
  availability: v.picklist(["In stock", "Low stock", "Sold out"]),
  shelf: shelfSchema,
  container: containerSchema,
});
export const fridgeListSchema = v.array(fridgeDrinkSchema);
export const barcodeSuggestionSchema = v.object({
  ...v.pick(productDetailsSchema, ["volumeMl", "alcoholByVolume", "imageUrl", "container", "shelf"]).entries,
  name: v.nullable(v.string()),
});
export const barcodeResultSchema = v.object({ product: v.nullable(barcodeSuggestionSchema) });
export const productTagListSchema = v.array(v.string());
export const productStatusResultSchema = v.object({ id: recordIdSchema, active: v.boolean() });
