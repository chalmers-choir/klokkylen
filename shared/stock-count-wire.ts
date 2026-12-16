import * as v from "valibot";
import {
  costSchema,
  inputIdSchema,
  matches,
  optionalTextSchema,
  optionalTimeSchema,
  parseInput,
  recordIdSchema,
  timestampSchema,
} from "./http-values";
import {
  auditFields,
  movementSchema,
  positiveQuantitySchema,
  quantitySchema,
  reasonSchema,
  recordHeader,
  signedQuantitySchema,
} from "./ledger-wire";

export const observationSchema = v.object({ quantity: quantitySchema, note: optionalTextSchema(1000) });
export type StockObservation = v.InferOutput<typeof observationSchema>;

export const bottleObservationSchema = v.object({ bottleId: inputIdSchema, remainingMl: quantitySchema });
export const foundBottleObservationSchema = v.object({ productId: inputIdSchema, remainingMl: positiveQuantitySchema });
const itemInputSchema = v.object({
  ...observationSchema.entries,
  productId: inputIdSchema,
  openingUnitCostMinor: v.nullish(quantitySchema, null),
});
export type StockCountItemInput = v.InferOutput<typeof itemInputSchema>;

export const stockCountBodySchema = v.pipe(
  v.object({
    effectiveAt: optionalTimeSchema,
    partial: v.boolean(),
    items: v.pipe(
      v.array(itemInputSchema),
      v.check((items) => new Set(items.map(({ productId }) => productId)).size === items.length, "Ange varje dryck bara en gång."),
    ),
    bottles: v.optional(
      v.pipe(
        v.array(bottleObservationSchema),
        v.check((bottles) => new Set(bottles.map(({ bottleId }) => bottleId)).size === bottles.length, "Ange varje flaska bara en gång."),
      ),
    ),
    foundBottles: v.optional(v.array(foundBottleObservationSchema)),
    note: observationSchema.entries.note,
    backdatingReason: reasonSchema,
  }),
  v.check(
    ({ items, bottles, foundBottles }) => Boolean(items.length || bottles?.length || foundBottles?.length),
    "Ange antal för minst en dryck.",
  ),
);
export type StockCountInput = v.InferOutput<typeof stockCountBodySchema>;
export function parseStockCountBody(body: unknown): { value: StockCountInput } | { error: string; status?: 404 } {
  const result = parseInput(stockCountBodySchema, body);
  if ("error" in result) return result;
  const { bottles, foundBottles, ...count } = result.value;
  return { value: { ...count, ...(bottles?.length && { bottles }), ...(foundBottles?.length && { foundBottles }) } };
}

export const stockCountSummarySchema = v.object({ ...recordHeader, partial: v.boolean(), fromReport: v.boolean() });
export const stockCountListSchema = v.array(stockCountSummarySchema);
export const stockCountItemSchema = v.object({
  productId: recordIdSchema,
  productName: v.string(),
  quantity: quantitySchema,
  note: v.nullable(v.string()),
  expectedQuantity: v.nullable(signedQuantitySchema),
  difference: v.nullable(signedQuantitySchema),
  openingStock: v.boolean(),
  unitCostMinor: v.nullable(costSchema),
  fallbackCostMinor: v.nullish(v.pipe(v.number(), v.finite())),
  unknownCost: v.boolean(),
});
const reportFields = {
  id: recordIdSchema,
  productId: recordIdSchema,
  reportedAt: timestampSchema,
  reportedBy: v.nullable(v.string()),
};
export const reportDecisionSchema = v.picklist(["confirmed", "denied"]);
export const pendingReportSchema = v.object({ ...reportFields, productName: v.string() });
export const stockCountReportSchema = v.object({
  ...reportFields,
  decision: reportDecisionSchema,
  resolvedQuantity: quantitySchema,
});
export const countableBottleSchema = v.object({
  bottleId: recordIdSchema,
  productId: recordIdSchema,
  productName: v.string(),
  volumeMl: quantitySchema,
  arrivedAt: timestampSchema,
});
export const expectedBottleSchema = v.object({ ...countableBottleSchema.entries, remainingMl: signedQuantitySchema });
export const stockCountBottleSchema = v.object({
  bottleId: recordIdSchema,
  productId: recordIdSchema,
  productName: v.string(),
  volumeMl: quantitySchema,
  remainingMl: quantitySchema,
  found: v.boolean(),
  expectedMl: v.nullable(signedQuantitySchema),
  differenceMl: v.nullable(signedQuantitySchema),
});
export const stockCountSchema = v.object({
  ...stockCountSummarySchema.entries,
  ...auditFields,
  accountId: v.nullable(recordIdSchema),
  note: v.nullable(v.string()),
  report: v.nullable(stockCountReportSchema),
  items: v.array(stockCountItemSchema),
  bottles: v.array(stockCountBottleSchema),
  movements: v.array(movementSchema),
});
export const expectedStockSchema = v.object({
  id: recordIdSchema,
  name: v.string(),
  active: v.boolean(),
  expectedStock: v.nullable(signedQuantitySchema),
  averageCostKnown: v.optional(v.boolean()),
});
export const isStockCount = matches(stockCountSchema);
export const isStockCountList = matches(stockCountListSchema);
export const isCountableBottleList = matches(v.array(countableBottleSchema));
export const isExpectedBottleList = matches(v.array(expectedBottleSchema));
export const isExpectedStockList = matches(v.array(expectedStockSchema));
