import * as v from "valibot";

/** Records per page in the record lists, which page by the ID of the last record shown. */
export const listPageSize = 50;
export const maxListPageSize = 500;

export const recordIdSchema = v.pipe(v.string(), v.regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i));
export const inputIdSchema = v.pipe(recordIdSchema, v.toLowerCase());

export const calendarDateSchema = v.pipe(
  v.string(),
  v.isoDate(),
  v.check((date) => date >= "0001-01-01" && new Date(date).toISOString().slice(0, 10) === date),
);

export const timestampSchema = v.pipe(
  v.string(),
  v.regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/),
  v.check((time) => v.is(calendarDateSchema, time.slice(0, 10)) && Number.isFinite(Date.parse(time))),
);
export const eventTimeSchema = v.pipe(
  timestampSchema,
  v.transform((value) => new Date(value)),
);
export const optionalTimeSchema = v.nullish(eventTimeSchema, null);

export const textSchema = (limit: number) =>
  v.pipe(
    v.string(),
    v.maxLength(limit),
    v.check((value) => !value.includes("\0")),
    v.trim(),
    v.nonEmpty(),
  );
export const optionalTextSchema = (limit: number) =>
  v.pipe(
    v.nullish(v.string(), null),
    v.transform((value) => (value?.trim() ? value : null)),
    v.nullable(textSchema(limit)),
  );
export const integerSchema = v.pipe(v.number(), v.integer());
export const wholeNumberSchema = (min: number, max: number) => v.pipe(integerSchema, v.minValue(min), v.maxValue(max));
export const costSchema = v.pipe(v.number(), v.finite(), v.minValue(0));
export const savedIdSchema = v.object({ id: recordIdSchema });
export const statusSchema = v.picklist(["saved", "void"]);
export const labelField = (label: string) => `Ogiltigt värde för ${label}.`;

export function matches<S extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(schema: S) {
  return (value: unknown) => v.is(schema, value);
}
export const isRecordId = matches(recordIdSchema);

export function parseEventTime(value: unknown) {
  const result = v.safeParse(eventTimeSchema, value);
  return result.success ? result.output : null;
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

export function inputError(issue: v.BaseIssue<unknown>, fallback = "begäran") {
  const field = issue.path
    ?.map(({ key }) => key)
    .filter((key) => typeof key === "string")
    .at(-1);
  return issue.message === "Invalid input" || !issue.message.startsWith("Ange ")
    ? labelField(typeof field === "string" ? (fieldLabels[field] ?? field) : fallback)
    : issue.message;
}

export type WireSchema = v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>;

export function parseInput<S extends WireSchema>(schema: S, value: unknown): { value: v.InferOutput<S> } | { error: string; status?: 404 } {
  const result = v.safeParse(schema, value, { abortEarly: true });
  if (result.success) return { value: result.output };
  const issue = result.issues[0].issues?.[0] ?? result.issues[0];
  const key = issue.path?.at(-1)?.key;
  const missingId = issue.type === "regex" && (key === "id" || key === "productId");
  return { error: inputError(issue), ...(missingId && { status: 404 }) };
}
