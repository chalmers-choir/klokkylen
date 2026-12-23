import * as z from "zod";
import {
  costSchema,
  inputIdSchema,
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

export const observationSchema = z.object({ quantity: quantitySchema, note: optionalTextSchema(1000) });
export type StockObservation = z.output<typeof observationSchema>;

export const bottleObservationSchema = z.object({ bottleId: inputIdSchema, remainingMl: quantitySchema });
export const foundBottleObservationSchema = z.object({ productId: inputIdSchema, remainingMl: positiveQuantitySchema });
const itemInputSchema = z.object({
  ...observationSchema.shape,
  productId: inputIdSchema,
  openingUnitCostMinor: quantitySchema.nullable().default(null),
});
export type StockCountItemInput = z.output<typeof itemInputSchema>;

export const stockCountBodySchema = z
  .object({
    effectiveAt: optionalTimeSchema,
    partial: z.boolean(),
    items: z
      .array(itemInputSchema)
      .refine((items) => new Set(items.map(({ productId }) => productId)).size === items.length, "Ange varje dryck bara en gång."),
    bottles: z
      .array(bottleObservationSchema)
      .refine((bottles) => new Set(bottles.map(({ bottleId }) => bottleId)).size === bottles.length, "Ange varje flaska bara en gång.")
      .optional(),
    foundBottles: z.array(foundBottleObservationSchema).optional(),
    note: observationSchema.shape.note,
    backdatingReason: reasonSchema,
  })
  .refine(
    ({ items, bottles, foundBottles }) => Boolean(items.length || bottles?.length || foundBottles?.length),
    "Ange antal för minst en dryck.",
  );
export type StockCountInput = z.output<typeof stockCountBodySchema>;
export function parseStockCountBody(body: unknown): { value: StockCountInput } | { error: string; status?: 404 } {
  const result = parseInput(stockCountBodySchema, body);
  if ("error" in result) return result;
  const { bottles, foundBottles, ...count } = result.value;
  return { value: { ...count, ...(bottles?.length && { bottles }), ...(foundBottles?.length && { foundBottles }) } };
}

export const stockCountSummarySchema = z.object({ ...recordHeader, partial: z.boolean(), fromReport: z.boolean() });
export const stockCountListSchema = z.array(stockCountSummarySchema);
export const stockCountItemSchema = z.object({
  productId: recordIdSchema,
  productName: z.string(),
  quantity: quantitySchema,
  note: z.string().nullable(),
  expectedQuantity: signedQuantitySchema.nullable(),
  difference: signedQuantitySchema.nullable(),
  openingStock: z.boolean(),
  unitCostMinor: costSchema.nullable(),
  fallbackCostMinor: z.number().nullish(),
  unknownCost: z.boolean(),
});
const reportFields = {
  id: recordIdSchema,
  productId: recordIdSchema,
  reportedAt: timestampSchema,
  reportedBy: z.string().nullable(),
};
export const reportDecisionSchema = z.enum(["confirmed", "denied"]);
export const pendingReportSchema = z.object({ ...reportFields, productName: z.string() });
export const stockCountReportSchema = z.object({
  ...reportFields,
  decision: reportDecisionSchema,
  resolvedQuantity: quantitySchema,
});
export const countableBottleSchema = z.object({
  bottleId: recordIdSchema,
  productId: recordIdSchema,
  productName: z.string(),
  volumeMl: quantitySchema,
  arrivedAt: timestampSchema,
});
export const expectedBottleSchema = z.object({ ...countableBottleSchema.shape, remainingMl: signedQuantitySchema });
export const stockCountBottleSchema = z.object({
  bottleId: recordIdSchema,
  productId: recordIdSchema,
  productName: z.string(),
  volumeMl: quantitySchema,
  remainingMl: quantitySchema,
  found: z.boolean(),
  expectedMl: signedQuantitySchema.nullable(),
  differenceMl: signedQuantitySchema.nullable(),
});
export const stockCountSchema = z.object({
  ...stockCountSummarySchema.shape,
  ...auditFields,
  accountId: recordIdSchema.nullable(),
  note: z.string().nullable(),
  report: stockCountReportSchema.nullable(),
  items: z.array(stockCountItemSchema),
  bottles: z.array(stockCountBottleSchema),
  movements: z.array(movementSchema),
});
export const expectedStockSchema = z.object({
  id: recordIdSchema,
  name: z.string(),
  active: z.boolean(),
  expectedStock: signedQuantitySchema.nullable(),
  averageCostKnown: z.boolean().optional(),
});
export const countableBottleListSchema = z.array(countableBottleSchema);
export const expectedBottleListSchema = z.array(expectedBottleSchema);
export const expectedStockListSchema = z.array(expectedStockSchema);
