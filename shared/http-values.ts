import * as z from "zod";

/** Records per page in the record lists, which page by the ID of the last record shown. */
export const listPageSize = 50;
export const maxListPageSize = 500;

export const recordIdSchema = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
export const inputIdSchema = recordIdSchema.toLowerCase();

export const calendarDateSchema = z.iso.date().refine((date) => date >= "0001-01-01");

export const timestampSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/)
  .refine((time) => calendarDateSchema.safeParse(time.slice(0, 10)).success && Number.isFinite(Date.parse(time)));
export const eventTimeSchema = timestampSchema.transform((value) => new Date(value));
export const optionalTimeSchema = eventTimeSchema.nullable().default(null);

export const textSchema = (limit: number) =>
  z
    .string()
    .max(limit)
    .refine((value) => !value.includes("\0"))
    .trim()
    .min(1);
export const optionalTextSchema = (limit: number) =>
  z
    .string()
    .nullable()
    .default(null)
    .transform((value) => (value?.trim() ? value : null))
    .pipe(textSchema(limit).nullable());
export const integerSchema = z.number().int();
export const wholeNumberSchema = (min: number, max: number) => integerSchema.min(min).max(max);
export const costSchema = z.number().min(0);
export const savedIdSchema = z.object({ id: recordIdSchema });
export const statusSchema = z.enum(["saved", "void"]);
export const labelField = (label: string) => `Ogiltigt värde för ${label}.`;

export function matches<S extends z.ZodType>(schema: S) {
  return (value: unknown): value is z.input<S> => schema.safeParse(value).success;
}
export const isRecordId = matches(recordIdSchema);

export function parseEventTime(value: unknown) {
  const result = eventTimeSchema.safeParse(value);
  return result.success ? result.data : null;
}

const fieldLabels: Record<string, string> = {
  id: "id",
  before: "sidans startpunkt",
  limit: "sidstorlek",
  effectiveAt: "tidpunkten",
  at: "tidpunkten",
  amountMinor: "försäljningspriset",
  effectiveDate: "giltighetsdatumet",
  partial: "inventeringstypen",
  productId: "produkten",
  bottleId: "flaskan",
  quantity: "antalet",
  openingUnitCostMinor: "ingångslagrets inköpspris",
  bottles: "flaskorna",
  foundBottles: "hittade flaskor",
  remainingMl: "kvarvarande volym",
  items: "dryckerna",
  name: "namnet",
  note: "anteckningen",
  reason: "anledningen",
  backdatingReason: "anledningen till bakdatering",
  supplier: "leverantören",
  lines: "raderna",
  unitsPerPack: "förpackningsstorleken",
  netAmountMinor: "radbeloppet",
  purchasePriceMinor: "inköpspriset",
  pantPerCanMinor: "panten per burk",
  pantMinor: "panten",
  returnedPantMinor: "returpanten",
  receiptTotalMinor: "kvittobeloppet",
  amountCl: "mängden i cl",
  decision: "beslutet",
  hearted: "gillamarkeringen",
  active: "status",
  role: "rollen",
  q: "sökningen",
  kind: "typen",
  status: "status",
  range: "perioden",
  from: "från-datum",
  through: "till-datum",
  product: "produkten",
  tag: "taggen",
  by: "personen",
  liquor: "spritfiltret",
  view: "vyn",
  barcode: "streckkoden",
  barcodes: "streckkoderna",
  tags: "taggarna",
  productUrl: "produktlänken",
  imageUrl: "bildlänken",
  description: "beskrivningen",
  container: "förpackningen",
  shelf: "hyllplanet",
  volumeMl: "volymen",
  alcoholByVolume: "alkoholhalten",
  minLevel: "miniminivån",
  parLevel: "fyllnadsnivån",
  pourMl: "shotstorleken",
  initialPrice: "försäljningspriset",
  confirmDuplicateName: "namnbekräftelsen",
  returnTo: "returadressen",
  state: "inloggningens tillstånd",
  code: "inloggningskoden",
};

export type WireSchema = z.ZodType;

export function parseInput<S extends WireSchema>(schema: S, value: unknown): { value: z.output<S> } | { error: string; status?: 404 } {
  const result = schema.safeParse(value);
  if (result.success) return { value: result.data };
  const [first] = result.error.issues;
  // A union reports what was wrong with each of its options. Explain the first.
  const issue = (first?.code === "invalid_union" && first.errors[0]?.[0]) || first!;
  // Our own messages tell the reader what to enter. Zod's are in English, so name the field instead.
  if (issue.message.startsWith("Ange ")) return { error: issue.message };
  const field = issue.path.filter((key) => typeof key === "string").at(-1);
  const key = issue.path.at(-1);
  const missingId = issue.code === "invalid_format" && (key === "id" || key === "productId");
  return { error: labelField(field ? (fieldLabels[field] ?? field) : "begäran"), ...(missingId && { status: 404 }) };
}
