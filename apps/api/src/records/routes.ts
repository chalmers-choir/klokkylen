import { calendarDateSchema, inputIdSchema, statusSchema, textSchema } from "@klokkylen/contracts/http-values";
import {
  recordKindLabels,
  recordKinds,
  type RecordActorOption,
  type RecordErrorBody,
  type RecordErrorCode,
  type VoidedRecord,
} from "@klokkylen/contracts/ledger";
import {
  parseVoidRecordBody,
  recordActorListSchema,
  recordDetailSchema,
  recordKindSchema,
  recordListSchema,
  voidedRecordSchema,
  voidRecordSchema,
} from "@klokkylen/contracts/ledger-wire";
import { historyRangeSchema } from "@klokkylen/contracts/public-wire";
import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type { Context } from "hono";
import type postgres from "postgres";
import * as z from "zod";
import type { ViewerEnv } from "../auth/viewer";
import { csvDownload, csvMoney, csvTime } from "../csv";
import { routeErrors } from "../http-errors";
import { RequestError, readInput, readJson, readListPage, recordId, pageQuerySchema } from "../http-input";
import { inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { LedgerError, voidRecord } from "../ledger";
import { log } from "../log";
import { operation as describe } from "../openapi";

/** HTTP status of each ledger error, shared by every record write. */
function failure(code: RecordErrorCode, error: string): RecordErrorBody {
  return { code, error };
}

type RecordExportRow = Omit<import("@klokkylen/contracts/ledger").RecordSummary, "effectiveAt" | "recordedAt" | "voidedAt"> & {
  effectiveAt: Date;
  recordedAt: Date;
  voidedAt: Date | null;
  note: string | null;
  purchaseMinor: string | null;
  receiptTotalMinor: number | null;
  writeOffMinor: string | null;
};

/** Writes that apply to a record of any kind. */
const recordFiltersSchema = z.object({
  kind: z.array(recordKindSchema).default([]),
  product: z.array(inputIdSchema).default([]),
  productId: z.array(inputIdSchema).default([]),
  tag: z.array(textSchema(80)).default([]),
  by: z.array(z.union([inputIdSchema, textSchema(200).startsWith("name:")])).default([]),
  q: z.string().optional(),
  status: statusSchema.optional(),
  range: historyRangeSchema.default("all"),
  from: calendarDateSchema.optional(),
  through: calendarDateSchema.optional(),
  liquor: z.enum(["0", "1"]).optional(),
});

export function recordRoutes(db: PostgresJsDatabase | undefined, client?: postgres.Sql) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("RECORDS_UNAVAILABLE", "Stock database is unavailable."), 503));
  routes.onError(
    routeErrors({
      failure: failure("RECORD_REQUEST_FAILED", "Could not complete the record request."),
      codeRequestErrors: true,
    }),
  );

  routes.get(
    "/actors",
    describe({ id: "listRecordActors", summary: "People who saved records", response: recordActorListSchema }),
    async (c) => {
      const rows = await db.execute<RecordActorOption>(sql`
      select coalesce(r.account_id::text, 'name:' || r.actor_name) as value,
        coalesce(nullif(btrim(max(account.display_name)), ''), max(nullif(btrim(r.actor_name), '')), 'Admin') as label
      from klokkylen.records r left join klokkylen.accounts account on account.id = r.account_id
      where r.account_id is not null or nullif(btrim(r.actor_name), '') is not null
      group by coalesce(r.account_id::text, 'name:' || r.actor_name)
    `);
      return c.json([...rows].sort((a, b) => a.label.localeCompare(b.label, "sv-SE")));
    },
  );

  function recordsQuery(c: Context, exporting: boolean) {
    const query = c.req.queries();
    const filters = readInput(recordFiltersSchema, {
      ...c.req.query(),
      kind: query.kind,
      product: query.product,
      productId: query.productId,
      tag: query.tag,
      by: query.by,
    });
    const { kind: kinds, by, tag: tags, status, range, from, through } = filters;
    const products = [...filters.product, ...filters.productId];
    const q = filters.q?.replaceAll("\0", "").trim().slice(0, 100);
    const { limit, before: cursor } = exporting ? { limit: undefined, before: undefined } : readListPage(c);
    const list = (values: string[], cast: string) =>
      sql`array[${sql.join(
        values.map((value) => sql`${value}`),
        sql`, `,
      )}]::${sql.raw(cast)}[]`;
    const actorIds = by.filter((value) => !value.startsWith("name:"));
    const actorNames = by.filter((value) => value.startsWith("name:")).map((value) => value.slice(5));
    const hours = range === "all" ? undefined : range === "24h" ? 24 : Number(range) * 24;
    const needle = q ? q.toLocaleLowerCase("sv-SE") : undefined;
    const matchingKinds = needle ? recordKinds.filter((kind) => recordKindLabels[kind].toLocaleLowerCase("sv-SE").includes(needle)) : [];
    return sql`
      select r.id, r.kind, r.status, r.effective_at as "effectiveAt", r.recorded_at as "recordedAt",
        r.actor_name as "savedBy", supplier.name as "supplierName", r.voided_at as "voidedAt", r.voided_by_name as "voidedBy", r.void_reason as "voidReason",
        exists (select 1 from klokkylen.empty_reports er where er.count_id = r.id) as "fromReport",
        prod.names as "productNames", price.amount_minor as "priceMinor"
        ${
          exporting
            ? sql`, r.note,
          receipt.receipt_total_minor as "receiptTotalMinor",
          (select sum(line.net_amount_minor) from klokkylen.purchase_receipt_lines line
            join klokkylen.record_lines item on item.id = line.record_line_id where item.record_id = r.id) as "purchaseMinor",
          case when r.kind in ('waste', 'representation') then (
            select sum(abs(m.quantity) * m.unit_cost_minor)
            from klokkylen.stock_movements m where m.record_id = r.id
          ) end as "writeOffMinor"`
            : sql``
        }
      from klokkylen.records r
      left join klokkylen.suppliers supplier on supplier.id = r.supplier_id
      left join klokkylen.price_records price on price.record_id = r.id
      ${exporting ? sql`left join klokkylen.purchase_receipts receipt on receipt.record_id = r.id` : sql``}
      left join lateral (
        select coalesce(array_agg(distinct p.name order by p.name), '{}') as names, coalesce(array_agg(distinct p.id), '{}') as ids
        from (
          select l.product_id from klokkylen.record_lines l where l.record_id = r.id
          union select pr.product_id from klokkylen.price_records pr where pr.record_id = r.id
          union select m.product_id from klokkylen.stock_movements m where m.record_id = r.id
          union select (v->>'productId')::uuid from jsonb_array_elements(coalesce(r.voided_movements, '[]'::jsonb)) v
        ) pid join klokkylen.products p on p.id = pid.product_id
      ) prod on true
      where true
        ${kinds.length ? sql`and r.kind::text = any(${list(kinds, "text")})` : sql``}
        ${status ? sql`and r.status::text = ${status}` : sql``}
        ${
          cursor
            ? sql`and (r.effective_at, r.recorded_at, r.id) < (
          select cursor.effective_at, cursor.recorded_at, cursor.id from klokkylen.records cursor where cursor.id = ${cursor}::uuid
        )`
            : sql``
        }
        ${hours ? sql`and r.effective_at >= statement_timestamp() - ${hours} * interval '1 hour'` : sql``}
        ${from ? sql`and r.effective_at >= (${from}::date::timestamp at time zone 'Europe/Oslo')` : sql``}
        ${through ? sql`and r.effective_at < ((${through}::date + 1)::timestamp at time zone 'Europe/Oslo')` : sql``}
        ${products.length ? sql`and prod.ids && ${list(products, "uuid")}` : sql``}
        ${
          tags.length
            ? sql`and exists (select 1 from klokkylen.product_tags t
          where t.product_id = any(prod.ids) and t.tag_key = any(${list(tags, "text")}))`
            : sql``
        }
        ${
          filters.liquor === "1"
            ? sql`and exists (select 1 from klokkylen.products lp
          where lp.id = any(prod.ids) and lp.kind = 'liquor')`
            : sql``
        }
        ${
          by.length
            ? sql`and ((r.account_id is not null and r.account_id = any(${list(actorIds, "uuid")}))
          or (r.account_id is null and r.actor_name = any(${list(actorNames, "text")})))`
            : sql``
        }
        ${
          needle
            ? sql`and (
          exists (select 1 from unnest(prod.names) n where strpos(lower(n), ${needle}) > 0)
          or strpos(lower(coalesce(r.actor_name, '')), ${needle}) > 0
          or strpos(lower(coalesce(supplier.name, '')), ${needle}) > 0
          ${matchingKinds.length ? sql`or r.kind::text = any(${list([...matchingKinds], "text")})` : sql``}
        )`
            : sql``
        }
      order by r.effective_at desc, r.recorded_at desc, r.id desc
      ${limit === undefined ? sql`` : sql`limit ${limit}`}
    `;
  }

  routes.get(
    "/",
    describe({
      id: "listRecords",
      summary: "Saved records, newest first",
      query: z.object({ ...recordFiltersSchema.shape, ...pageQuerySchema.shape }),
      response: recordListSchema,
    }),
    async (c) => c.json(await db.execute(recordsQuery(c, false))),
  );
  routes.get(
    "/export.csv",
    describe({ id: "exportRecords", summary: "Saved records, as CSV", query: recordFiltersSchema, response: "csv" }),
    (c) => {
      if (!client) return c.json(failure("RECORDS_UNAVAILABLE", "Stock database is unavailable."), 503);
      log.info("export.downloaded", { file: "handelser", actorId: c.get("viewer").accountId });
      return csvDownload<RecordExportRow>(
        client,
        recordsQuery(c, true),
        "handelser",
        [
          "Händelse-ID",
          "Typ",
          "Status",
          "Gäller (Europe/Oslo)",
          "Sparad (Europe/Oslo)",
          "Sparad av",
          "Leverantör",
          "Produkter",
          "Anteckning",
          "Inköp exkl. pant (SEK)",
          "Kvittobelopp (SEK)",
          "Svinn eller representation (SEK)",
          "Försäljningspris (SEK)",
          "Makulerad (Europe/Oslo)",
          "Makulerad av",
          "Anledning",
        ],
        (row) => [
          row.id,
          recordKindLabels[row.kind],
          row.status === "void" ? "Makulerad" : "Sparad",
          csvTime(row.effectiveAt),
          csvTime(row.recordedAt),
          row.savedBy,
          row.supplierName,
          row.productNames.join(", "),
          row.note,
          csvMoney(row.purchaseMinor),
          csvMoney(row.receiptTotalMinor),
          csvMoney(row.writeOffMinor),
          csvMoney(row.priceMinor),
          csvTime(row.voidedAt),
          row.voidedBy,
          row.voidReason,
        ],
      );
    },
  );

  routes.get("/:id", describe({ id: "getRecord", summary: "One saved record", response: recordDetailSchema }), async (c) => {
    const id = recordId(c.req.param("id"));
    const rows = await db.execute(sql`
      select r.id, r.kind, r.status, r.effective_at as "effectiveAt", r.recorded_at as "recordedAt",
        r.actor_name as "savedBy", supplier.name as "supplierName", r.note, r.backdating_reason as "backdatingReason",
        r.voided_at as "voidedAt", r.voided_by_name as "voidedBy", r.void_reason as "voidReason",
        (select jsonb_build_object('productId', pr.product_id, 'amountMinor', pr.amount_minor, 'effectiveDate', pr.effective_date)
          from klokkylen.price_records pr where pr.record_id = r.id) as price,
        (select jsonb_build_object('productId', l.product_id, 'bottleId', l.bottle_id)
          from klokkylen.record_lines l where l.record_id = r.id and r.kind in ('bottle-opening', 'bottle-emptying') limit 1) as "bottleAction",
        exists (select 1 from klokkylen.empty_reports er where er.count_id = r.id) as "fromReport",
        coalesce(r.voided_movements, (select jsonb_agg(jsonb_build_object('productId', m.product_id, 'productName', p.name,
          'bottleId', m.bottle_id, 'quantity', m.quantity, 'balanceBefore', m.balance_after - m.quantity,
          'balanceAfter', m.balance_after) order by m.sequence)
          from klokkylen.stock_movements m join klokkylen.products p on p.id = m.product_id where m.record_id = r.id), '[]'::jsonb) as movements
      from klokkylen.records r left join klokkylen.suppliers supplier on supplier.id = r.supplier_id where r.id = ${id}::uuid
    `);
    if (!rows[0]) throw new RequestError("Record not found.", 404);
    return c.json(rows[0]);
  });

  routes.post(
    "/:id/void",
    describe({
      id: "voidRecord",
      summary: "Void a record with a reason",
      body: voidRecordSchema,
      idempotent: true,
      response: voidedRecordSchema,
    }),
    async (c) => {
      const id = recordId(c.req.param("id"));
      const parsed = parseVoidRecordBody(await readJson(c));
      if ("error" in parsed) {
        throw parsed.code === "REASON_REQUIRED" ? new LedgerError(parsed.code, parsed.error) : new RequestError(parsed.error);
      }
      const { accountId } = c.get("viewer");
      const { reason } = parsed.value;
      const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "record-void", { id, reason });
      const voided = await withInventoryOperation(db, operation, async (tx): Promise<VoidedRecord> => {
        const row = await voidRecord(tx, { recordId: id, reason, accountId });
        if (!row) throw new RequestError("Record not found.", 404);
        return {
          ...row,
          status: "void",
          effectiveAt: row.effectiveAt.toISOString(),
          recordedAt: row.recordedAt.toISOString(),
          voidedAt: row.voidedAt.toISOString(),
        };
      });
      log.info("record.voided", { recordId: id, actorId: accountId });
      return c.json(voided);
    },
  );

  return routes;
}
