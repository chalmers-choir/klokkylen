import * as v from "valibot";
import {
  eventTimeSchema,
  inputIdSchema,
  matches,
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
export const supplierChoiceSchema = v.union([
  v.object({ id: inputIdSchema, name: v.optional(v.never()) }),
  v.object({ name: textSchema(maxSupplierNameLength), id: v.optional(v.never()) }),
]);
export const stockPurchaseLineInputSchema = v.pipe(
  v.object({
    productId: inputIdSchema,
    quantity: positiveQuantitySchema,
    unitsPerPack: v.nullish(positiveQuantitySchema, null),
    netAmountMinor: quantitySchema,
    purchasePriceMinor: v.nullish(quantitySchema, null),
    pantPerCanMinor: v.nullish(quantitySchema, null),
    note: optionalTextSchema(1000),
  }),
  v.forward(
    v.check((line) => stockPurchaseUnits(line) <= maxStockQuantity, "Ange ett mindre antal enheter per rad."),
    ["quantity"],
  ),
  v.forward(
    v.check(
      (line) => line.purchasePriceMinor === null || line.purchasePriceMinor * stockPurchaseUnits(line) === line.netAmountMinor,
      "Ange ett radbelopp som stämmer med antal enheter och inköpspris.",
    ),
    ["netAmountMinor"],
  ),
);
export type StockPurchaseLineInput = v.InferOutput<typeof stockPurchaseLineInputSchema>;

export const stockPurchaseBodySchema = v.object({
  effectiveAt: eventTimeSchema,
  supplier: v.nullish(supplierChoiceSchema, null),
  lines: v.pipe(v.array(stockPurchaseLineInputSchema), v.minLength(1), v.maxLength(100)),
  receiptTotalMinor: v.nullish(receiptTotalSchema, null),
  pantMinor: v.nullish(quantitySchema, null),
  returnedPantMinor: v.pipe(
    v.nullish(quantitySchema, 0),
    v.transform((value) => value ?? 0),
  ),
  note: optionalTextSchema(1000),
  backdatingReason: reasonSchema,
});
export type StockPurchaseInput = v.InferOutput<typeof stockPurchaseBodySchema>;
export const parseStockPurchaseBody = (body: unknown) => parseInput(stockPurchaseBodySchema, body);

export const stockPurchaseSummarySchema = v.object({ ...recordHeader, supplier: v.nullable(supplierSchema) });
export const stockPurchaseLineSchema = v.object({
  productId: recordIdSchema,
  quantity: quantitySchema,
  unitsPerPack: v.nullable(quantitySchema),
  netAmountMinor: quantitySchema,
  pantMinor: v.nullable(quantitySchema),
  note: v.nullable(v.string()),
});
export const stockPurchaseReceiptSchema = v.object({
  receiptTotalMinor: v.nullable(receiptTotalSchema),
  pantMinor: v.nullable(quantitySchema),
  returnedPantMinor: quantitySchema,
  note: v.nullable(v.string()),
  lines: v.array(stockPurchaseLineSchema),
});
export const stockPurchaseSchema = v.object({
  ...stockPurchaseSummarySchema.entries,
  ...stockPurchaseReceiptSchema.entries,
  ...auditFields,
  accountId: v.nullable(recordIdSchema),
  lines: v.array(v.object({ ...stockPurchaseLineSchema.entries, id: recordIdSchema })),
  movements: v.array(movementSchema),
});
export const isStockPurchaseSummary = matches(stockPurchaseSummarySchema);
export const isStockPurchase = matches(stockPurchaseSchema);
export const isStockPurchaseList = matches(v.array(stockPurchaseSummarySchema));
