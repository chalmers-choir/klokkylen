import * as v from "valibot";
import type { InferOutput } from "valibot";
import { calendarDateSchema } from "./http-values";
import type { historyTotalsSchema, historyPointSchema, historySchema, topSellerSchema, estimatedProfitSchema } from "./public-wire";

export const historyRanges = ["24h", "7", "30", "90", "365", "all"] as const;
export const historyRangeSchema = v.picklist(historyRanges);
export type HistoryRange = InferOutput<typeof historyRangeSchema>;

export function readHistoryRange(value: unknown) {
  if (v.is(historyRangeSchema, value)) return value;
}

export const historyRangeLabels: Record<HistoryRange, string> = {
  "24h": "24 h",
  "7": "7 dagar",
  "30": "30 dagar",
  "90": "90 dagar",
  "365": "365 dagar",
  all: "Allt",
};

export function readHistoryDate(value: unknown) {
  if (v.is(calendarDateSchema, value)) return value;
}

export type HistoryTotals = InferOutput<typeof historyTotalsSchema>;

export type HistoryPoint = InferOutput<typeof historyPointSchema>;

export type InventoryHistory = InferOutput<typeof historySchema>;

export type TopSeller = InferOutput<typeof topSellerSchema>;

export type EstimatedProfit = InferOutput<typeof estimatedProfitSchema>;
