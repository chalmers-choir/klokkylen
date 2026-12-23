import type * as z from "zod";
import type { ProductDetails } from "./catalogue";
import type { LedgerErrorCode } from "./ledger";
import type {
  stockPurchaseLineSchema,
  stockPurchaseBodySchema,
  stockPurchaseReceiptSchema,
  stockPurchaseSummarySchema,
  stockPurchaseSchema,
} from "./stock-purchase-wire";

/** Most liquor bottles an Inköp line can bring. */
export const maxLiquorBottlesPerLine = 1000;

/**
 * Drinks an Inköp can record: unit drinks, and liquor with a known bottle volume, since each liquor unit arrives as
 * a bottle holding its full volume.
 */
export function isStockPurchaseProduct({ kind, volumeMl }: Pick<ProductDetails, "kind" | "volumeMl">) {
  return kind === "unit" || (volumeMl ?? 0) > 0;
}

export type StockPurchaseLine = z.output<typeof stockPurchaseLineSchema>;

export type SaveStockPurchaseBody = z.input<typeof stockPurchaseBodySchema>;

export type StockPurchaseReceipt = z.output<typeof stockPurchaseReceiptSchema>;

export type StockPurchaseSummary = z.output<typeof stockPurchaseSummarySchema>;

export type StockPurchase = z.output<typeof stockPurchaseSchema>;

export type StockPurchaseErrorCode =
  | "OPERATION_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | LedgerErrorCode
  | "STOCK_PURCHASES_UNAVAILABLE"
  | "STOCK_PURCHASE_REQUEST_FAILED";

export type StockPurchaseErrorBody = { code: StockPurchaseErrorCode; error: string };

export function stockPurchaseUnits(line: Pick<StockPurchaseLine, "quantity" | "unitsPerPack">) {
  return line.quantity * (line.unitsPerPack ?? 1);
}

export const defaultCanPantMinor = 200;

export function canPant(line: Pick<StockPurchaseLine, "quantity" | "unitsPerPack">, rate = defaultCanPantMinor) {
  return stockPurchaseUnits(line) * rate;
}

export function recordedReceiptAmount(receipt: { lines: readonly Pick<StockPurchaseLine, "netAmountMinor" | "pantMinor">[] }) {
  return receipt.lines.reduce((total, line) => total + line.netAmountMinor + (line.pantMinor ?? 0), 0);
}
