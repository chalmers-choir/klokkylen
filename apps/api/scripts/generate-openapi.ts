import { createAuthCookies } from "@chalmers-choir/auth";
// Writes contracts/openapi.json from the route descriptions. The app is only read: the database is never contacted.
import { productSchema } from "@klokkylen/contracts/catalogue-wire";
import type { WireSchema } from "@klokkylen/contracts/http-values";
import { movementSchema, recordSummarySchema } from "@klokkylen/contracts/ledger-wire";
import { liquorBottleSchema } from "@klokkylen/contracts/liquor-wire";
import { errorBodySchema, inventoryFiguresSchema } from "@klokkylen/contracts/public-wire";
import postgres from "postgres";
import * as z from "zod";
import { createApp } from "../src/app";
import { accessWith } from "../src/auth";
import type { HubSignIn } from "../src/auth/hub";
import { describedOperation, type Operation } from "../src/openapi";

/** Schemas used in several places, which get a name of their own in the specification. */
const definitions = z.registry<{ id: string }>();
for (const [id, schema] of Object.entries({
  ErrorBody: errorBodySchema,
  InventoryFigures: inventoryFiguresSchema,
  LiquorBottle: liquorBottleSchema,
  Product: productSchema,
  RecordSummary: recordSummarySchema,
  StockMovement: movementSchema,
}))
  definitions.add(schema, { id });

const components: Record<string, unknown> = {};

// What JSON Schema can't express, such as custom checks, is left out and stays a runtime check in the API.
function schemaOf(schema: WireSchema, io: "input" | "output") {
  const converted = z.toJSONSchema(schema, {
    io,
    metadata: definitions,
    unrepresentable: "any",
    override: ({ jsonSchema }) => {
      // The API ignores fields it doesn't know, so clients may meet new ones.
      if (jsonSchema.additionalProperties === false) delete jsonSchema.additionalProperties;
      // Zod adds JavaScript's own integer limits, and a long pattern beside the date format.
      if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
      if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER) delete jsonSchema.minimum;
      if (jsonSchema.format === "date") delete jsonSchema.pattern;
      if (jsonSchema.format === "starts_with") delete jsonSchema.format;
    },
  });
  const { $schema: _, $defs, ...own } = JSON.parse(JSON.stringify(converted).replaceAll("#/$defs/", "#/components/schemas/"));
  for (const [name, { id: _id, ...definition }] of Object.entries<Record<string, unknown>>($defs ?? {})) components[name] = definition;
  return own;
}

function describe(
  path: string,
  { id, summary, query, body, idempotent, response, status = 200, failures = {}, conditionalImage }: Operation,
) {
  const parameters = [
    ...[...path.matchAll(/:(\w+)/g)].map(([, name]) => ({ name, in: "path", required: true, schema: { type: "string" } })),
    ...Object.entries<WireSchema>(query?.shape ?? {}).map(([name, schema]) => ({
      name,
      in: "query",
      required: !schema.safeParse(undefined).success,
      schema: schemaOf(schema, "input"),
    })),
    ...(idempotent ? [{ name: "Idempotency-Key", in: "header", schema: { type: "string", format: "uuid" } }] : []),
    ...(conditionalImage ? [{ name: "If-None-Match", in: "header", schema: { type: "string" } }] : []),
  ];
  const image = Object.fromEntries(
    ["image/png", "image/jpeg", "image/webp"].map((type) => [type, { schema: { type: "string", format: "binary" } }]),
  );
  const content =
    response === "image"
      ? image
      : response === "csv"
        ? { "text/csv": { schema: { type: "string" } } }
        : response && { "application/json": { schema: schemaOf(response, "output") } };
  return {
    operationId: id,
    summary,
    ...(parameters.length && { parameters }),
    ...(body && {
      requestBody: { required: true, content: body === "image" ? image : { "application/json": { schema: schemaOf(body, "input") } } },
    }),
    responses: {
      [status]: { description: summary, ...(content && { content }) },
      ...(conditionalImage ? { 304: { description: "The authorized current image has not changed." } } : {}),
      ...Object.fromEntries(
        Object.entries(failures).map(([code, failure]) => [
          code,
          {
            description: failure.description,
            ...(failure.response && { content: { "application/json": { schema: schemaOf(failure.response, "output") } } }),
          },
        ]),
      ),
      default: {
        description: "The request was refused or failed.",
        content: { "application/json": { schema: schemaOf(z.array(errorBodySchema), "output").items } },
      },
    },
  };
}

async function metadataOnly(): Promise<never> {
  throw new Error("The OpenAPI exporter only reads route descriptions.");
}
const hub: HubSignIn = {
  begin: metadataOnly,
  finish: metadataOnly,
  issuer: "https://hub.invalid",
  secure: true,
  cookies: createAuthCookies({ origin: new URL("https://app.invalid"), repository: "klokkylen", cookieSecret: "x".repeat(32) }),
};
const client = postgres("postgres://openapi.invalid/none");
const app = createApp(client, accessWith(client, { hub, localSignIn: true }));

const paths: Record<string, Record<string, ReturnType<typeof describe>>> = {};
const undescribed = new Set<string>();
for (const { method, path, handler } of app.routes) {
  if (method === "ALL") continue;
  const operation = describedOperation(handler);
  if (operation) {
    undescribed.delete(`${method} ${path}`);
    (paths[path.replace(/:(\w+)/g, "{$1}")] ??= {})[method.toLowerCase()] = describe(path, operation);
  } else if (!paths[path.replace(/:(\w+)/g, "{$1}")]?.[method.toLowerCase()]) undescribed.add(`${method} ${path}`);
}
// The specification can't silently miss a route.
if (undescribed.size) throw new Error(`Describe these routes with operation(): ${[...undescribed].join(", ")}`);

const document = {
  openapi: "3.1.0",
  info: { title: "Klokkylen API", version: "1" },
  paths,
  components: { schemas: Object.fromEntries(Object.entries(components).sort(([a], [b]) => a.localeCompare(b))) },
};
await Bun.write(new URL("../../../contracts/openapi.json", import.meta.url), JSON.stringify(document, null, 2) + "\n");
