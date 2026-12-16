import type { InferOutput, InferInput } from "valibot";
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

export const stockCountPaths = {
  base: "/stock-counts",
  /** Expected stock of every drink at a time, read by the Count review. `?at=` defaults to now. */
  expected: "/expected",
  bottles: "/bottles",
  expectedBottles: "/expected-bottles",
  detail: "/:id",
} as const;

/**
 * A drink's expected stock at a count's effective time: the balance the saved records give just before the count,
 * or null while the drink has no history then. A count of a drink without history records its Opening stock.
 */
export type ExpectedStock = InferOutput<typeof expectedStockSchema>;

/** Uncounted drinks a full count's Zero check must resolve: any with known stock, inactive ones only while some is expected. */
export function needsZeroCheck({ active, expectedStock }: Pick<ExpectedStock, "active" | "expectedStock">) {
  return expectedStock !== null && (active || expectedStock > 0);
}

export type SaveStockCountBody = InferInput<typeof stockCountBodySchema>;

export type CountableBottle = InferOutput<typeof countableBottleSchema>;

export type ExpectedBottle = InferOutput<typeof expectedBottleSchema>;

export type BottleObservation = InferOutput<typeof bottleObservationSchema>;

export type FoundBottleObservation = InferOutput<typeof foundBottleObservationSchema>;

export type StockCountBottle = InferOutput<typeof stockCountBottleSchema>;

export type StockCountSummary = InferOutput<typeof stockCountSummarySchema>;

export type StockCountItem = InferOutput<typeof stockCountItemSchema>;

export type StockCountReport = InferOutput<typeof stockCountReportSchema>;

export type StockCount = InferOutput<typeof stockCountSchema>;

export type PendingEmptyReport = InferOutput<typeof pendingReportSchema>;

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
