import * as v from "valibot";
import { matches, recordIdSchema } from "./http-values";

export const suppliersPath = "/suppliers";
export const maxSupplierNameLength = 80;

export const supplierSchema = v.object({ id: recordIdSchema, name: v.string() });
export type Supplier = v.InferOutput<typeof supplierSchema>;

/** Picks a supplier for an Inköp: an existing one by ID, or a name that is added when it is new (ignoring case). */
export type SupplierChoice = { id: string } | { name: string };

export const isSupplier = matches(supplierSchema);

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
