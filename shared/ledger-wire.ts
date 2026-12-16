import * as v from "valibot";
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
export const voidRecordSchema = v.object({ reason: textSchema(maxReasonLength) });
export function parseVoidRecordBody(body: unknown) {
  const parsed = parseInput(voidRecordSchema, body);
  if ("value" in parsed) return parsed;
  const reason = v.safeParse(v.object({ reason: reasonSchema }), body);
  const code = reason.success && reason.output.reason === null ? "REASON_REQUIRED" : "INVALID_INPUT";
  return { error: code === "REASON_REQUIRED" ? "Ange en anledning till makuleringen." : parsed.error, code } as const;
}

export const recordKindSchema = v.picklist(recordKinds);
export const quantitySchema = wholeNumberSchema(0, maxStockQuantity);
export const positiveQuantitySchema = wholeNumberSchema(1, maxStockQuantity);
export const signedQuantitySchema = wholeNumberSchema(-maxStockQuantity - 1, maxStockQuantity);
export const recordHeader = { id: recordIdSchema, status: statusSchema, effectiveAt: timestampSchema, recordedAt: timestampSchema };
export const auditFields = {
  savedBy: v.nullable(v.string()),
  backdatingReason: v.nullable(v.string()),
  voidedAt: v.nullable(timestampSchema),
  voidedBy: v.nullable(v.string()),
  voidReason: v.nullable(v.string()),
};
export const voidedRecordSchema = v.object({
  ...recordHeader,
  kind: recordKindSchema,
  status: v.literal("void"),
  voidedAt: timestampSchema,
  voidedBy: v.nullable(v.string()),
  voidReason: v.string(),
});

export const movementSchema = v.object({
  productId: recordIdSchema,
  bottleId: v.nullable(recordIdSchema),
  quantity: signedQuantitySchema,
  unitCostMinor: costSchema,
  balanceBefore: signedQuantitySchema,
  balanceAfter: signedQuantitySchema,
  averageCostAfterMinor: costSchema,
});

const recordFields = {
  ...recordHeader,
  ...v.omit(v.object(auditFields), ["backdatingReason"]).entries,
  kind: recordKindSchema,
  fromReport: v.boolean(),
  supplierName: v.nullable(v.string()),
};
export const recordSummarySchema = v.object({
  ...recordFields,
  productNames: v.array(v.string()),
  priceMinor: v.nullable(integerSchema),
});
export const recordListSchema = v.array(recordSummarySchema);
export const recordActorSchema = v.object({ value: v.string(), label: v.string() });
export const recordActorListSchema = v.array(recordActorSchema);
export const recordDetailSchema = v.object({
  ...recordFields,
  note: v.nullable(v.string()),
  backdatingReason: auditFields.backdatingReason,
  price: v.nullable(v.object({ productId: recordIdSchema, amountMinor: integerSchema, effectiveDate: v.string() })),
  bottleAction: v.nullable(v.object({ productId: recordIdSchema, bottleId: recordIdSchema })),
  movements: v.array(
    v.object({
      productId: recordIdSchema,
      productName: v.string(),
      bottleId: v.nullable(recordIdSchema),
      quantity: integerSchema,
      balanceBefore: integerSchema,
      balanceAfter: integerSchema,
    }),
  ),
});

export const isVoidedRecord = matches(voidedRecordSchema);
export const isRecordList = matches(recordListSchema);
export const isRecordDetail = matches(recordDetailSchema);
export const isRecordActorList = matches(recordActorListSchema);
