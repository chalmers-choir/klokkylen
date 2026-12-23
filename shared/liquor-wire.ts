import * as z from "zod";
import { costSchema, integerSchema, matches, optionalTimeSchema, parseInput, recordIdSchema, timestampSchema } from "./http-values";
import { quantitySchema, reasonSchema } from "./ledger-wire";

export const bottleActionBodySchema = z.object({ effectiveAt: optionalTimeSchema, backdatingReason: reasonSchema });
export type BottleActionInput = z.output<typeof bottleActionBodySchema>;
export const parseBottleActionBody = (body: unknown) => parseInput(bottleActionBodySchema, body);

export const liquorProductSchema = z.object({
  id: recordIdSchema,
  name: z.string(),
  imageUrl: z.string().nullable(),
  tags: z.array(z.string()),
  volumeMl: quantitySchema.nullable(),
  remainingMl: integerSchema,
  opened: quantitySchema,
  unopened: quantitySchema,
  hasPastStock: z.boolean(),
});
export const liquorProductListSchema = z.array(liquorProductSchema);
export const bottleStatusSchema = z.enum(["unopened", "opened", "empty"]);
export const liquorBottleSchema = z.object({
  id: recordIdSchema,
  stockPurchaseId: recordIdSchema.nullable(),
  stockCountId: recordIdSchema.optional(),
  arrivedAt: timestampSchema,
  volumeMl: quantitySchema,
  remainingMl: integerSchema,
  costMinor: costSchema,
  status: bottleStatusSchema,
  openedAt: timestampSchema.nullable(),
  openingId: recordIdSchema.nullable(),
  emptyingId: recordIdSchema.nullable(),
});
export const liquorProductDetailSchema = z.object({ bottles: z.array(liquorBottleSchema) });
export const bottleActionResultSchema = z.object({
  id: recordIdSchema,
  kind: z.enum(["bottle-opening", "bottle-emptying"]),
  bottle: liquorBottleSchema,
});
export const isLiquorProductList = matches(liquorProductListSchema);
export const isLiquorProductDetail = matches(liquorProductDetailSchema);
export const isBottleActionResult = matches(bottleActionResultSchema);
