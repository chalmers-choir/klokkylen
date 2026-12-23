import type * as z from "zod";
import type { LedgerErrorCode } from "./ledger";
import type {
  expectedStockSchema,
  stockCountBodySchema,
  countableBottleSchema,
  expectedBottleSchema,
  bottleObservationSchema,
  foundBottleObservationSchema,
  stockCountBottleSchema,
  stockCountSummarySchema,
  stockCountItemSchema,
  stockCountReportSchema,
  stockCountSchema,
  pendingReportSchema,
} from "./stock-count-wire";

export const maxStockQuantity = 2147483647;

/**
 * A drink's expected stock at a count's effective time: the balance the saved records give just before the count,
 * or null while the drink has no history then. A count of a drink without history records its Opening stock.
 */
export type ExpectedStock = z.output<typeof expectedStockSchema>;

/** Uncounted drinks a full count's Zero check must resolve: any with known stock, inactive ones only while some is expected. */
export function needsZeroCheck({ active, expectedStock }: Pick<ExpectedStock, "active" | "expectedStock">) {
  return expectedStock !== null && (active || expectedStock > 0);
}

export type SaveStockCountBody = z.input<typeof stockCountBodySchema>;

export type CountableBottle = z.output<typeof countableBottleSchema>;

export type ExpectedBottle = z.output<typeof expectedBottleSchema>;

export type BottleObservation = z.output<typeof bottleObservationSchema>;

export type FoundBottleObservation = z.output<typeof foundBottleObservationSchema>;

export type StockCountBottle = z.output<typeof stockCountBottleSchema>;

export type StockCountSummary = z.output<typeof stockCountSummarySchema>;

export type StockCountItem = z.output<typeof stockCountItemSchema>;

export type StockCountReport = z.output<typeof stockCountReportSchema>;

export type StockCount = z.output<typeof stockCountSchema>;

export type PendingEmptyReport = z.output<typeof pendingReportSchema>;

export type StockCountErrorCode =
  | "OPERATION_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  /** A full count left out a drink the Zero check covers. */
  | "ZERO_CHECK_REQUIRED"
  | LedgerErrorCode
  | "STOCK_COUNTS_UNAVAILABLE"
  | "STOCK_COUNT_REQUEST_FAILED";

export type StockCountErrorBody = { code: StockCountErrorCode; error: string };
