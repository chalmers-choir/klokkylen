import * as z from "zod";
import { inputIdSchema } from "./http-values";

export const formats = ["image/jpeg", "image/png", "image/webp"] as const;
export const maxReceiptBytes = 150_000;

export const uploadQuerySchema = z.object({ replaces: inputIdSchema.optional() });
export const imageActionSchema = z.object({
  id: inputIdSchema,
  action: z.enum(["up", "down", "remove"]),
});
export const imageActionResultSchema = z.object({ ok: z.literal(true) });
export const imagesSchema = z.array(z.object({ id: inputIdSchema, size: z.number(), contentType: z.enum(formats) }));
