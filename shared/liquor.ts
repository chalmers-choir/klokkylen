import type { InferOutput, InferInput } from "valibot";
import type { LedgerErrorCode } from "./ledger";
import type {
  liquorProductSchema,
  liquorBottleSchema,
  bottleStatusSchema,
  liquorProductDetailSchema,
  bottleActionBodySchema,
  bottleActionResultSchema,
} from "./liquor-wire";

export const liquorPaths = {
  base: "/liquor",
  detail: "/:productId",
  opening: "/bottles/:id/opening",
  emptying: "/bottles/:id/emptying",
} as const;

/** A liquor product in Sprit with the bottles in stock, that is with liquor left in them. */
export type LiquorProduct = InferOutput<typeof liquorProductSchema>;

export type BottleStatus = InferOutput<typeof bottleStatusSchema>;

/** A liquor bottle from an Inköp or Stock count, with how much remains in it. */
export type LiquorBottle = InferOutput<typeof liquorBottleSchema>;

export type LiquorProductDetail = InferOutput<typeof liquorProductDetailSchema>;

/** Öppna and Töm take effect now unless an effective time is given. */
export type BottleActionBody = InferInput<typeof bottleActionBodySchema>;

export type BottleActionKind = "bottle-opening" | "bottle-emptying";

/** The saved Öppna or Töm record and the bottle as it is afterwards. */
export type BottleActionResult = InferOutput<typeof bottleActionResultSchema>;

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
