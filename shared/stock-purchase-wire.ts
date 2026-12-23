import * as z from "zod";
import {
  eventTimeSchema,
  inputIdSchema,
  optionalTextSchema,
  parseInput,
  recordIdSchema,
  textSchema,
  wholeNumberSchema,
} from "./http-values";
import { auditFields, movementSchema, positiveQuantitySchema, quantitySchema, reasonSchema, recordHeader } from "./ledger-wire";
import { maxStockQuantity } from "./stock-counts";
import { stockPurchaseUnits } from "./stock-purchases";
import { maxSupplierNameLength, supplierSchema } from "./suppliers";

const receiptTotalSchema = wholeNumberSchema(-maxStockQuantity - 1, maxStockQuantity);
export const supplierChoiceSchema = z.union([
  z.object({ id: inputIdSchema, name: z.never().optional() }),
  z.object({ name: textSchema(maxSupplierNameLength), id: z.never().optional() }),
]);
export const stockPurchaseLineInputSchema = z
  .object({
    productId: inputIdSchema,
    quantity: positiveQuantitySchema,
    unitsPerPack: positiveQuantitySchema.nullable().default(null),
    netAmountMinor: quantitySchema,
    purchasePriceMinor: quantitySchema.nullable().default(null),
    pantPerCanMinor: quantitySchema.nullable().default(null),
    note: optionalTextSchema(1000),
  })
  .refine((line) => stockPurchaseUnits(line) <= maxStockQuantity, { error: "Ange ett mindre antal enheter per rad.", path: ["quantity"] })
  .refine((line) => line.purchasePriceMinor === null || line.purchasePriceMinor * stockPurchaseUnits(line) === line.netAmountMinor, {
    error: "Ange ett radbelopp som stämmer med antal enheter och inköpspris.",
    path: ["netAmountMinor"],
  });
export type StockPurchaseLineInput = z.output<typeof stockPurchaseLineInputSchema>;

export const stockPurchaseBodySchema = z.object({
  effectiveAt: eventTimeSchema,
  supplier: supplierChoiceSchema.nullable().default(null),
  lines: z.array(stockPurchaseLineInputSchema).min(1).max(100),
  receiptTotalMinor: receiptTotalSchema.nullable().default(null),
  pantMinor: quantitySchema.nullable().default(null),
  returnedPantMinor: quantitySchema
    .nullable()
    .default(0)
    .transform((value) => value ?? 0),
  note: optionalTextSchema(1000),
  backdatingReason: reasonSchema,
});
export type StockPurchaseInput = z.output<typeof stockPurchaseBodySchema>;
export const parseStockPurchaseBody = (body: unknown) => parseInput(stockPurchaseBodySchema, body);

export const stockPurchaseSummarySchema = z.object({ ...recordHeader, supplier: supplierSchema.nullable() });
export const stockPurchaseLineSchema = z.object({
  productId: recordIdSchema,
  quantity: quantitySchema,
  unitsPerPack: quantitySchema.nullable(),
  netAmountMinor: quantitySchema,
  pantMinor: quantitySchema.nullable(),
  note: z.string().nullable(),
});
export const stockPurchaseReceiptSchema = z.object({
  receiptTotalMinor: receiptTotalSchema.nullable(),
  pantMinor: quantitySchema.nullable(),
  returnedPantMinor: quantitySchema,
  note: z.string().nullable(),
  lines: z.array(stockPurchaseLineSchema),
});
export const stockPurchaseSchema = z.object({
  ...stockPurchaseSummarySchema.shape,
  ...stockPurchaseReceiptSchema.shape,
  ...auditFields,
  accountId: recordIdSchema.nullable(),
  lines: z.array(z.object({ ...stockPurchaseLineSchema.shape, id: recordIdSchema })),
  movements: z.array(movementSchema),
});
export const stockPurchaseListSchema = z.array(stockPurchaseSummarySchema);
