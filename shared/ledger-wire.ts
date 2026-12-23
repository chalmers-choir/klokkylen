import * as z from "zod";
import {
  costSchema,
  integerSchema,
  matches,
  optionalTextSchema,
  parseInput,
  recordIdSchema,
  statusSchema,
  textSchema,
  timestampSchema,
  wholeNumberSchema,
} from "./http-values";
import { maxReasonLength, recordKinds } from "./ledger";
import { maxStockQuantity } from "./stock-counts";

export const reasonSchema = optionalTextSchema(maxReasonLength);
export const voidRecordSchema = z.object({ reason: textSchema(maxReasonLength) });
export function parseVoidRecordBody(body: unknown) {
  const parsed = parseInput(voidRecordSchema, body);
  if ("value" in parsed) return parsed;
  const reason = z.object({ reason: reasonSchema }).safeParse(body);
  const code = reason.success && reason.data.reason === null ? "REASON_REQUIRED" : "INVALID_INPUT";
  return { error: code === "REASON_REQUIRED" ? "Ange en anledning till makuleringen." : parsed.error, code } as const;
}

export const recordKindSchema = z.enum(recordKinds);
export const quantitySchema = wholeNumberSchema(0, maxStockQuantity);
export const positiveQuantitySchema = wholeNumberSchema(1, maxStockQuantity);
export const signedQuantitySchema = wholeNumberSchema(-maxStockQuantity - 1, maxStockQuantity);
export const recordHeader = { id: recordIdSchema, status: statusSchema, effectiveAt: timestampSchema, recordedAt: timestampSchema };
export const auditFields = {
  savedBy: z.string().nullable(),
  backdatingReason: z.string().nullable(),
  voidedAt: timestampSchema.nullable(),
  voidedBy: z.string().nullable(),
  voidReason: z.string().nullable(),
};
export const voidedRecordSchema = z.object({
  ...recordHeader,
  kind: recordKindSchema,
  status: z.literal("void"),
  voidedAt: timestampSchema,
  voidedBy: z.string().nullable(),
  voidReason: z.string(),
});

export const movementSchema = z.object({
  productId: recordIdSchema,
  bottleId: recordIdSchema.nullable(),
  quantity: signedQuantitySchema,
  unitCostMinor: costSchema,
  balanceBefore: signedQuantitySchema,
  balanceAfter: signedQuantitySchema,
  averageCostAfterMinor: costSchema,
});

const recordFields = {
  ...recordHeader,
  ...z.object(auditFields).omit({ backdatingReason: true }).shape,
  kind: recordKindSchema,
  fromReport: z.boolean(),
  supplierName: z.string().nullable(),
};
export const recordSummarySchema = z.object({
  ...recordFields,
  productNames: z.array(z.string()),
  priceMinor: integerSchema.nullable(),
});
export const recordListSchema = z.array(recordSummarySchema);
export const recordActorSchema = z.object({ value: z.string(), label: z.string() });
export const recordActorListSchema = z.array(recordActorSchema);
export const recordDetailSchema = z.object({
  ...recordFields,
  note: z.string().nullable(),
  backdatingReason: auditFields.backdatingReason,
  price: z.object({ productId: recordIdSchema, amountMinor: integerSchema, effectiveDate: z.string() }).nullable(),
  bottleAction: z.object({ productId: recordIdSchema, bottleId: recordIdSchema }).nullable(),
  movements: z.array(
    z.object({
      productId: recordIdSchema,
      productName: z.string(),
      bottleId: recordIdSchema.nullable(),
      quantity: integerSchema,
      balanceBefore: integerSchema,
      balanceAfter: integerSchema,
    }),
  ),
});

export const isRecordList = matches(recordListSchema);
export const isRecordDetail = matches(recordDetailSchema);
