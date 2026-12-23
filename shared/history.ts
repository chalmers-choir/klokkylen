import * as z from "zod";
import { calendarDateSchema } from "./http-values";
import type { historyTotalsSchema, historyPointSchema, historySchema, topSellerSchema, estimatedProfitSchema } from "./public-wire";

export const historyRanges = ["24h", "7", "30", "90", "365", "all"] as const;
export const historyRangeSchema = z.enum(historyRanges);
export type HistoryRange = z.output<typeof historyRangeSchema>;

export function readHistoryRange(value: unknown) {
  return historyRangeSchema.safeParse(value).data;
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
  return calendarDateSchema.safeParse(value).data;
}

export type HistoryTotals = z.output<typeof historyTotalsSchema>;

export type HistoryPoint = z.output<typeof historyPointSchema>;

export type InventoryHistory = z.output<typeof historySchema>;

export type TopSeller = z.output<typeof topSellerSchema>;

export type EstimatedProfit = z.output<typeof estimatedProfitSchema>;
