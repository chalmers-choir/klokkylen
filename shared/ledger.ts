import type { InferOutput, InferInput } from "valibot";
import type {
  voidRecordSchema,
  movementSchema,
  voidedRecordSchema,
  recordActorSchema,
  recordSummarySchema,
  recordDetailSchema,
} from "./ledger-wire";
/** Errors any record write can return from the stock ledger. */
export type LedgerErrorCode = "FUTURE_EFFECTIVE_TIME" | "REASON_REQUIRED" | "RECORD_ALREADY_VOID";

export type RecordStatus = "saved" | "void";

export type RecordKind =
  | "stock-purchase"
  | "stock-count"
  | "waste"
  | "representation"
  | "bottle-opening"
  | "bottle-emptying"
  | "price"
  | "sale";

/** A record may take effect up to this long after the server's clock; the save then clamps it to the recorded time. */
export const maxEffectiveLeadMs = 5 * 60_000;

/** A record taking effect more than this long before it is recorded needs a reason. */
export const backdatingReasonAfterMs = 7 * 24 * 60 * 60_000;

export function needsBackdatingReason(effectiveAt: Date, recordedAt: Date) {
  return recordedAt.valueOf() - effectiveAt.valueOf() > backdatingReasonAfterMs;
}

/** Longest reason for voiding or backdating a record. */
export const maxReasonLength = 500;

/**
 * One drink's change in stock caused by a saved record. A negative balance is allowed and flagged where it is shown.
 * Liquor moves in ml, one bottle per movement, at the bottle's cost per ml.
 */
export type StockMovement = InferOutput<typeof movementSchema>;

/** Who saved a record, and who voided it, when and why. */
export type RecordAudit = {
  status: RecordStatus;
  savedBy: string | null;
  backdatingReason: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
};

export const recordPaths = {
  base: "/records",
  void: "/:id/void",
} as const;

export type VoidRecordBody = InferInput<typeof voidRecordSchema>;

export type VoidedRecord = InferOutput<typeof voidedRecordSchema>;

export type RecordErrorCode =
  | "OPERATION_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | LedgerErrorCode
  | "RECORDS_UNAVAILABLE"
  | "RECORD_REQUEST_FAILED";

export type RecordErrorBody = { code: RecordErrorCode; error: string };

export const recordKinds = [
  "stock-purchase",
  "stock-count",
  "waste",
  "representation",
  "bottle-opening",
  "bottle-emptying",
  "price",
  "sale",
] as const satisfies readonly RecordKind[];

export const recordKindLabels: Record<RecordKind, string> = {
  "stock-purchase": "Inköp",
  "stock-count": "Inventering",
  waste: "Svinn",
  representation: "Representation",
  "bottle-opening": "Öppna flaska",
  "bottle-emptying": "Töm flaska",
  price: "Pris",
  sale: "Försäljning",
};

/** A person who saved records, as a filter choice. The value is an account ID, or `name:` and a name for older records. */
export type RecordActorOption = InferOutput<typeof recordActorSchema>;

export type RecordSummary = InferOutput<typeof recordSummarySchema>;
export type RecordDetail = InferOutput<typeof recordDetailSchema>;
