import type * as z from "zod";
import type { LedgerErrorCode } from "./ledger";
import type {
  liquorProductSchema,
  liquorBottleSchema,
  bottleStatusSchema,
  liquorProductDetailSchema,
  bottleActionBodySchema,
  bottleActionResultSchema,
} from "./liquor-wire";

/** A liquor product in Sprit with the bottles in stock, that is with liquor left in them. */
export type LiquorProduct = z.output<typeof liquorProductSchema>;

export type BottleStatus = z.output<typeof bottleStatusSchema>;

/** A liquor bottle from an Inköp or Stock count, with how much remains in it. */
export type LiquorBottle = z.output<typeof liquorBottleSchema>;

export type LiquorProductDetail = z.output<typeof liquorProductDetailSchema>;

/** Öppna and Töm take effect now unless an effective time is given. */
export type BottleActionBody = z.input<typeof bottleActionBodySchema>;

export type BottleActionKind = "bottle-opening" | "bottle-emptying";

/** The saved Öppna or Töm record and the bottle as it is afterwards. */
export type BottleActionResult = z.output<typeof bottleActionResultSchema>;

export type LiquorErrorCode =
  | "OPERATION_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "BOTTLE_ALREADY_OPENED"
  | "BOTTLE_EMPTY"
  | LedgerErrorCode
  | "LIQUOR_UNAVAILABLE"
  | "LIQUOR_REQUEST_FAILED";

export type LiquorErrorBody = { code: LiquorErrorCode; error: string };

export function bottleStatus({ remainingMl, openedAt }: { remainingMl: number; openedAt: unknown }): BottleStatus {
  if (remainingMl <= 0) return "empty";
  return openedAt ? "opened" : "unopened";
}
