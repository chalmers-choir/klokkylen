import * as v from "valibot";
import { inputIdSchema } from "./http-values";
import { stockPurchasePaths } from "./stock-purchases";

export const receiptPath = `${stockPurchasePaths.detail}/images` as const;
export const formats = ["image/jpeg", "image/png", "image/webp"] as const;
export const maxReceiptBytes = 150_000;

export const uploadSchema = v.object({
  contentType: v.picklist(formats),
  size: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(maxReceiptBytes)),
  replaces: v.optional(inputIdSchema),
});
export const imageActionSchema = v.object({
  id: inputIdSchema,
  action: v.picklist(["finish", "up", "down", "remove"]),
});
export const imagesSchema = v.array(v.object({ id: inputIdSchema, size: v.number(), contentType: v.picklist(formats) }));
export const ticketSchema = v.object({ id: inputIdSchema, url: v.pipe(v.string(), v.url()) });
