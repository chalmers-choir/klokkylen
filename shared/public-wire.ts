import * as z from "zod";
import { productKinds } from "./catalogue";
import { historyRangeSchema } from "./history";
import { eventTimeSchema, integerSchema, recordIdSchema, savedIdSchema, timestampSchema } from "./http-values";
import { pendingReportSchema } from "./stock-count-wire";
import { inventoryViews } from "./valuation";
import { parseSystembolagetProduct } from "./wishes";

export const heartSchema = z.object({ hearted: z.boolean() });
export const wishSavedSchema = z.object({ saved: z.literal(true) });
export const wishArchiveSchema = savedIdSchema;
export const wishGroupSchema = z.object({
  id: recordIdSchema,
  productNumber: z.string(),
  productUrl: z.string(),
  memberCount: integerSchema,
});
export const wishGroupsSchema = z.array(wishGroupSchema);
export const wishBodySchema = z.object({
  productUrl: z
    .string()
    .transform((value) => parseSystembolagetProduct(value))
    .refine((product) => product !== null, "Ange en produktlänk från Systembolaget.")
    .transform((product) => product!),
});
export const pendingReportsSchema = z.array(pendingReportSchema);
export const belowMinimumDrinkSchema = z.object({
  productId: recordIdSchema,
  name: z.string(),
  kind: z.enum(productKinds),
  balance: integerSchema,
  minLevel: integerSchema,
  parLevel: integerSchema.nullable(),
  suggestedQuantity: integerSchema.nullable(),
});
export const shoppingListSchema = z.object({ belowMinimum: z.array(belowMinimumDrinkSchema), wishes: wishGroupsSchema });

export const inventoryViewSchema = z.enum(inventoryViews);
export const inventoryFiguresSchema = z.object({
  purchaseValueMinor: z.number(),
  sellingValueMinor: z.number(),
  averagePurchasePriceMinor: z.number().nullable(),
  stockSize: z.number(),
  unknownCost: z.number(),
  missingSellingPrice: z.number(),
  unknownMeasurements: z.number(),
});
const byInventoryView = <T extends z.ZodType>(schema: T) => z.object({ drinks: schema, liquor: schema });
const totals = {
  knownPurchaseValueMinor: z.number(),
  sellingValueMinor: z.number(),
  unknownCostUnits: z.number(),
  unknownCostBottles: z.number(),
  inventory: byInventoryView(inventoryFiguresSchema),
};
export const valuationSchema = z.object({
  ...totals,
  at: timestampSchema,
  drinkPurchaseValueMinor: z.number(),
  liquorPurchaseValueMinor: z.number(),
  negativeBalances: z.array(z.object({ productId: recordIdSchema, name: z.string(), kind: z.enum(productKinds), quantity: z.number() })),
  uncostedDrinks: z.array(
    z.object({ productId: recordIdSchema, name: z.string(), quantity: integerSchema, countId: recordIdSchema.nullable() }),
  ),
});
export const historyTotalsSchema = z.object({ ...totals, sellableUnits: z.number(), presentLiquorBottles: z.number() });
export const historyPointSchema = z.object({ ...historyTotalsSchema.shape, at: timestampSchema, hasEvent: z.boolean() });
export const estimatedProfitSchema = z.object({ amountMinor: z.number().nullable(), unrecordedSales: z.number(), unvalued: z.number() });
export const topSellerSchema = z.object({ productId: recordIdSchema, name: z.string(), quantity: z.number() });
export const historySchema = z.object({
  from: timestampSchema,
  through: timestampSchema,
  points: z.array(historyPointSchema),
  estimatedProfit: byInventoryView(estimatedProfitSchema),
  topSellers: byInventoryView(z.array(topSellerSchema)),
});
export { historyRangeSchema };
export const historyQuerySchema = z.object({
  range: historyRangeSchema.default("30"),
  view: inventoryViewSchema.default("drinks"),
});
export const valuationQuerySchema = z.object({
  at: eventTimeSchema.optional(),
  view: inventoryViewSchema.default("drinks"),
});

export const signInRoleSchema = z.object({ role: z.enum(["admin", "member"]) });
export const sessionSchema = z.object({
  accountId: recordIdSchema,
  name: z.string().nullable(),
  admin: z.boolean(),
  renewalRequired: z.boolean(),
});
export const signInMethodsSchema = z.object({ hub: z.boolean(), local: z.boolean() });

/** The deployments CSK's runtime contract names. */
export const environments = ["development", "test", "preview", "staging", "production"] as const;
export type Environment = (typeof environments)[number];
export const healthSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
  environment: z.enum(environments).optional(),
});
export const unavailableSchema = healthSchema.extend({ status: z.literal("unavailable") });
export const errorBodySchema = z.object({ code: z.string().optional(), error: z.string().optional() });
