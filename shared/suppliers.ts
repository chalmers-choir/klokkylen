import * as z from "zod";
import { recordIdSchema } from "./http-values";

export const maxSupplierNameLength = 80;

export const supplierSchema = z.object({ id: recordIdSchema, name: z.string() });
export const supplierListSchema = z.array(supplierSchema);
export type Supplier = z.output<typeof supplierSchema>;

/** Picks a supplier for an Inköp: an existing one by ID, or a name that is added when it is new (ignoring case). */
export type SupplierChoice = { id: string } | { name: string };

export function sameSupplierName(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Turns the text typed in a supplier field into a choice: blank is no supplier, a known name picks that supplier. */
export function supplierChoice(text: string, known: readonly Supplier[]): SupplierChoice | null {
  const name = text.trim();
  if (!name) return null;
  const existing = known.find((supplier) => sameSupplierName(supplier.name, name));
  return existing ? { id: existing.id } : { name };
}
