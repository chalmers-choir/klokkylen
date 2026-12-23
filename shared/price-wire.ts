import * as z from "zod";
import { calendarDateSchema, matches, parseInput, recordIdSchema, statusSchema, timestampSchema, wholeNumberSchema } from "./http-values";

export const maxPriceMinor = 2147483647;
export const priceSchema = z.object({ amountMinor: wholeNumberSchema(0, maxPriceMinor), effectiveDate: calendarDateSchema });
export const parsePriceBody = (body: unknown) => parseInput(priceSchema, body);

export const priceEntrySchema = z.object({
  ...priceSchema.shape,
  id: recordIdSchema,
  status: statusSchema,
  savedAt: timestampSchema,
  savedBy: z.string().nullable(),
  voidedAt: timestampSchema.nullable(),
  voidedBy: z.string().nullable(),
  voidReason: z.string().nullable(),
});
export const priceEntryListSchema = z.array(priceEntrySchema);
export const isPriceEntry = matches(priceEntrySchema);
