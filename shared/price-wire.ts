import * as v from "valibot";
import { calendarDateSchema, matches, parseInput, recordIdSchema, statusSchema, timestampSchema, wholeNumberSchema } from "./http-values";

export const maxPriceMinor = 2147483647;
export const priceSchema = v.object({ amountMinor: wholeNumberSchema(0, maxPriceMinor), effectiveDate: calendarDateSchema });
export const parsePriceBody = (body: unknown) => parseInput(priceSchema, body);

export const priceEntrySchema = v.object({
  ...priceSchema.entries,
  id: recordIdSchema,
  status: statusSchema,
  savedAt: timestampSchema,
  savedBy: v.nullable(v.string()),
  voidedAt: v.nullable(timestampSchema),
  voidedBy: v.nullable(v.string()),
  voidReason: v.nullable(v.string()),
});
export const priceEntryListSchema = v.array(priceEntrySchema);
export const isPriceEntryList = matches(priceEntryListSchema);
export const isPriceEntry = matches(priceEntrySchema);
