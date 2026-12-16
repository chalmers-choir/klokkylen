import type { InferOutput, InferInput } from "valibot";
import type { writeOffLineSchema, writeOffLineInputSchema, writeOffSummarySchema, writeOffSchema } from "./write-off-wire";
import type { LedgerErrorCode } from "./ledger";

/** Svinn (waste) lowers stock with a reason; Representation is drinks given away on CSK's behalf. */
export type WriteOffKind = "waste" | "representation";

/** The URL path each kind is served under, below `/api`. */
export const writeOffPaths = {
  waste: "/waste",
  representation: "/representation",
  detail: "/:id",
} as const;

export const wasteReasons = ["broken", "expired", "spilt"] as const;
export type WasteReason = (typeof wasteReasons)[number];

export const wasteReasonLabels: Record<WasteReason, string> = {
  broken: "Trasig",
  expired: "Utgången",
  spilt: "Spilld",
};

export type WriteOffLine = InferOutput<typeof writeOffLineSchema>;

export type SaveWriteOffLine = InferInput<typeof writeOffLineInputSchema>;

export type SaveWriteOffBody = {
  effectiveAt: string;
  lines: SaveWriteOffLine[];
  /** Required for Svinn; not allowed on Representation. */
  reason?: WasteReason;
  note?: string | null;
  /** Required when the effective time is more than 7 days ago. */
  backdatingReason?: string | null;
};

export type WriteOffSummary = InferOutput<typeof writeOffSummarySchema>;

export type WriteOff = InferOutput<typeof writeOffSchema>;

export type WriteOffErrorCode =
  | "OPERATION_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | LedgerErrorCode
  | "WRITE_OFFS_UNAVAILABLE"
  | "WRITE_OFF_REQUEST_FAILED";

export type WriteOffErrorBody = { code: WriteOffErrorCode; error: string };
