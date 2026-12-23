import * as v from "valibot";
import { productKinds } from "./catalogue";
import { historyRangeSchema } from "./history";
import { eventTimeSchema, integerSchema, recordIdSchema, savedIdSchema, timestampSchema } from "./http-values";
import { pendingReportSchema } from "./stock-count-wire";
import { inventoryViews } from "./valuation";
import { parseSystembolagetProduct } from "./wishes";

export const heartSchema = v.object({ hearted: v.boolean() });
export const wishSavedSchema = v.object({ saved: v.literal(true) });
export const wishArchiveSchema = savedIdSchema;
export const wishGroupSchema = v.object({
  id: recordIdSchema,
  productNumber: v.string(),
  productUrl: v.string(),
  memberCount: integerSchema,
});
export const wishGroupsSchema = v.array(wishGroupSchema);
export const wishBodySchema = v.object({
  productUrl: v.pipe(
    v.string(),
    v.transform((value) => parseSystembolagetProduct(value)),
    v.check((product) => product !== null, "Ange en produktlänk från Systembolaget."),
    v.transform((product) => product!),
  ),
});
export const pendingReportsSchema = v.array(pendingReportSchema);
export const belowMinimumDrinkSchema = v.object({
  productId: recordIdSchema,
  name: v.string(),
  kind: v.picklist(productKinds),
  balance: integerSchema,
  minLevel: integerSchema,
  parLevel: v.nullable(integerSchema),
  suggestedQuantity: v.nullable(integerSchema),
});
export const shoppingListSchema = v.object({ belowMinimum: v.array(belowMinimumDrinkSchema), wishes: wishGroupsSchema });

export const inventoryViewSchema = v.picklist(inventoryViews);
export const inventoryFiguresSchema = v.object({
  purchaseValueMinor: v.number(),
  sellingValueMinor: v.number(),
  averagePurchasePriceMinor: v.nullable(v.number()),
  stockSize: v.number(),
  unknownCost: v.number(),
  missingSellingPrice: v.number(),
  unknownMeasurements: v.number(),
});
const byInventoryView = <T extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(schema: T) =>
  v.object({ drinks: schema, liquor: schema });
const totals = {
  knownPurchaseValueMinor: v.number(),
  sellingValueMinor: v.number(),
  unknownCostUnits: v.number(),
  unknownCostBottles: v.number(),
  inventory: byInventoryView(inventoryFiguresSchema),
};
export const valuationSchema = v.object({
  ...totals,
  at: timestampSchema,
  drinkPurchaseValueMinor: v.number(),
  liquorPurchaseValueMinor: v.number(),
  negativeBalances: v.array(
    v.object({ productId: recordIdSchema, name: v.string(), kind: v.picklist(productKinds), quantity: v.number() }),
  ),
  uncostedDrinks: v.array(
    v.object({ productId: recordIdSchema, name: v.string(), quantity: integerSchema, countId: v.nullable(recordIdSchema) }),
  ),
});
export const historyTotalsSchema = v.object({ ...totals, sellableUnits: v.number(), presentLiquorBottles: v.number() });
export const historyPointSchema = v.object({ ...historyTotalsSchema.entries, at: timestampSchema, hasEvent: v.boolean() });
export const estimatedProfitSchema = v.object({ amountMinor: v.nullable(v.number()), unrecordedSales: v.number(), unvalued: v.number() });
export const topSellerSchema = v.object({ productId: recordIdSchema, name: v.string(), quantity: v.number() });
export const historySchema = v.object({
  from: timestampSchema,
  through: timestampSchema,
  points: v.array(historyPointSchema),
  estimatedProfit: byInventoryView(estimatedProfitSchema),
  topSellers: byInventoryView(v.array(topSellerSchema)),
});
export { historyRangeSchema };
export const historyQuerySchema = v.object({
  range: v.optional(historyRangeSchema, "30"),
  view: v.optional(inventoryViewSchema, "drinks"),
});
export const valuationQuerySchema = v.object({
  at: v.optional(eventTimeSchema),
  view: v.optional(inventoryViewSchema, "drinks"),
});

export const signInRoleSchema = v.object({ role: v.picklist(["admin", "member"]) });
export const sessionSchema = v.object({
  accountId: recordIdSchema,
  name: v.nullable(v.string()),
  admin: v.boolean(),
  renewalRequired: v.boolean(),
});
export const signInMethodsSchema = v.object({ hub: v.boolean(), local: v.boolean() });

/** The deployments CSK's runtime contract names. */
export const environments = ["development", "test", "preview", "staging", "production"] as const;
export type Environment = (typeof environments)[number];
export const healthSchema = v.object({
  status: v.literal("ok"),
  version: v.string(),
  environment: v.optional(v.picklist(environments)),
});
export const errorBodySchema = v.object({ code: v.optional(v.string()), error: v.optional(v.string()) });
