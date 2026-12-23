import * as z from "zod";
import { eventTimeSchema, inputIdSchema, matches, optionalTextSchema, parseInput, recordIdSchema } from "./http-values";
import { auditFields, movementSchema, positiveQuantitySchema, quantitySchema, reasonSchema, recordHeader } from "./ledger-wire";
import { maxStockQuantity } from "./stock-counts";
import { wasteReasons, type WriteOffKind } from "./write-offs";

const writeOffKindSchema = z.enum(["waste", "representation"]);
const wasteReasonSchema = z.enum(wasteReasons);
const lineInputFields = { productId: inputIdSchema, note: optionalTextSchema(1000) };
const unitLineSchema = z.object({
  ...lineInputFields,
  quantity: positiveQuantitySchema,
  bottleId: z.never().optional(),
  amountCl: z.never().optional(),
});
const liquorLineSchema = z.object({
  ...lineInputFields,
  bottleId: inputIdSchema,
  quantity: z.never().optional(),
  amountCl: z.number().refine((cl) => {
    const ml = Math.round(cl * 10);
    return ml / 10 === cl && ml >= 1 && ml <= maxStockQuantity;
  }, "Ange en positiv mängd i cl med högst en decimal."),
});
export const writeOffLineInputSchema = z.union([unitLineSchema, liquorLineSchema]);
const baseFields = {
  effectiveAt: eventTimeSchema,
  lines: z
    .array(
      writeOffLineInputSchema.transform((line) =>
        line.amountCl === undefined
          ? { productId: line.productId, note: line.note, quantity: line.quantity }
          : { productId: line.productId, note: line.note, bottleId: line.bottleId, quantity: Math.round(line.amountCl * 10) },
      ),
    )
    .min(1)
    .max(100),
  note: optionalTextSchema(1000),
  backdatingReason: reasonSchema,
};
export const wasteBodySchema = z.object({ ...baseFields, reason: wasteReasonSchema });
export const representationBodySchema = z.object({ ...baseFields, reason: z.null().default(null) });
export type WriteOffInput = z.output<typeof wasteBodySchema | typeof representationBodySchema>;
export const parseWriteOffBody = (kind: WriteOffKind, body: unknown) =>
  parseInput(kind === "waste" ? wasteBodySchema : representationBodySchema, body);

export const writeOffLineSchema = z.object({
  productId: recordIdSchema,
  quantity: quantitySchema,
  note: z.string().nullable(),
  bottleId: recordIdSchema.optional(),
});
export const writeOffSummarySchema = z.object({ ...recordHeader, kind: writeOffKindSchema, reason: wasteReasonSchema.nullable() });
export const writeOffSchema = z.object({
  ...writeOffSummarySchema.shape,
  ...auditFields,
  accountId: recordIdSchema.nullable(),
  note: z.string().nullable(),
  lines: z.array(z.object({ ...writeOffLineSchema.shape, id: recordIdSchema })),
  movements: z.array(movementSchema),
});
export const isWriteOff = matches(writeOffSchema);
export const writeOffListSchema = z.array(writeOffSummarySchema);
