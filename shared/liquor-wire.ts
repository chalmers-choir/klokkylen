import * as v from "valibot";
import { costSchema, integerSchema, matches, optionalTimeSchema, parseInput, recordIdSchema, timestampSchema } from "./http-values";
import { quantitySchema, reasonSchema } from "./ledger-wire";

export const bottleActionBodySchema = v.object({ effectiveAt: optionalTimeSchema, backdatingReason: reasonSchema });
export type BottleActionInput = v.InferOutput<typeof bottleActionBodySchema>;
export const parseBottleActionBody = (body: unknown) => parseInput(bottleActionBodySchema, body);

export const liquorProductSchema = v.object({
  id: recordIdSchema,
  name: v.string(),
  imageUrl: v.nullable(v.string()),
  tags: v.array(v.string()),
  volumeMl: v.nullable(quantitySchema),
  remainingMl: integerSchema,
  opened: quantitySchema,
  unopened: quantitySchema,
  hasPastStock: v.boolean(),
});
export const liquorProductListSchema = v.array(liquorProductSchema);
export const bottleStatusSchema = v.picklist(["unopened", "opened", "empty"]);
export const liquorBottleSchema = v.object({
  id: recordIdSchema,
  stockPurchaseId: v.nullable(recordIdSchema),
  stockCountId: v.optional(recordIdSchema),
  arrivedAt: timestampSchema,
  volumeMl: quantitySchema,
  remainingMl: integerSchema,
  costMinor: costSchema,
  status: bottleStatusSchema,
  openedAt: v.nullable(timestampSchema),
  openingId: v.nullable(recordIdSchema),
  emptyingId: v.nullable(recordIdSchema),
});
export const liquorProductDetailSchema = v.object({ bottles: v.array(liquorBottleSchema) });
export const bottleActionResultSchema = v.object({
  id: recordIdSchema,
  kind: v.picklist(["bottle-opening", "bottle-emptying"]),
  bottle: liquorBottleSchema,
});
export const isLiquorProductList = matches(liquorProductListSchema);
export const isLiquorProductDetail = matches(liquorProductDetailSchema);
export const isBottleActionResult = matches(bottleActionResultSchema);
