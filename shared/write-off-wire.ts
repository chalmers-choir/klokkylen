import * as v from "valibot";
import { eventTimeSchema, inputIdSchema, matches, optionalTextSchema, parseInput, recordIdSchema } from "./http-values";
import { auditFields, movementSchema, positiveQuantitySchema, quantitySchema, reasonSchema, recordHeader } from "./ledger-wire";
import { maxStockQuantity } from "./stock-counts";
import { wasteReasons, type WriteOffKind } from "./write-offs";

const writeOffKindSchema = v.picklist(["waste", "representation"]);
const wasteReasonSchema = v.picklist(wasteReasons);
const lineInputFields = { productId: inputIdSchema, note: optionalTextSchema(1000) };
const unitLineSchema = v.object({
  ...lineInputFields,
  quantity: positiveQuantitySchema,
  bottleId: v.optional(v.never()),
  amountCl: v.optional(v.never()),
});
const liquorLineSchema = v.object({
  ...lineInputFields,
  bottleId: inputIdSchema,
  quantity: v.optional(v.never()),
  amountCl: v.pipe(
    v.number(),
    v.check((cl) => {
      const ml = Math.round(cl * 10);
      return ml / 10 === cl && ml >= 1 && ml <= maxStockQuantity;
    }, "Ange en positiv mängd i cl med högst en decimal."),
  ),
});
export const writeOffLineInputSchema = v.union([unitLineSchema, liquorLineSchema]);
const baseFields = {
  effectiveAt: eventTimeSchema,
  lines: v.pipe(
    v.array(
      v.pipe(
        writeOffLineInputSchema,
        v.transform((line) =>
          line.amountCl === undefined
            ? { productId: line.productId, note: line.note, quantity: line.quantity }
            : { productId: line.productId, note: line.note, bottleId: line.bottleId, quantity: Math.round(line.amountCl * 10) },
        ),
      ),
    ),
    v.minLength(1),
    v.maxLength(100),
  ),
  note: optionalTextSchema(1000),
  backdatingReason: reasonSchema,
};
export const wasteBodySchema = v.object({ ...baseFields, reason: wasteReasonSchema });
export const representationBodySchema = v.object({ ...baseFields, reason: v.optional(v.null(), null) });
export type WriteOffInput = v.InferOutput<typeof wasteBodySchema | typeof representationBodySchema>;
export const parseWriteOffBody = (kind: WriteOffKind, body: unknown) =>
  parseInput(kind === "waste" ? wasteBodySchema : representationBodySchema, body);

export const writeOffLineSchema = v.object({
  productId: recordIdSchema,
  quantity: quantitySchema,
  note: v.nullable(v.string()),
  bottleId: v.optional(recordIdSchema),
});
export const writeOffSummarySchema = v.object({ ...recordHeader, kind: writeOffKindSchema, reason: v.nullable(wasteReasonSchema) });
export const writeOffSchema = v.object({
  ...writeOffSummarySchema.entries,
  ...auditFields,
  accountId: v.nullable(recordIdSchema),
  note: v.nullable(v.string()),
  lines: v.array(v.object({ ...writeOffLineSchema.entries, id: recordIdSchema })),
  movements: v.array(movementSchema),
});
export const isWriteOff = matches(writeOffSchema);
export const writeOffListSchema = v.array(writeOffSummarySchema);
