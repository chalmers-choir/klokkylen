import { inventoryViewLabels, type InventoryFigures, type InventoryView } from "@klokkylen/contracts/valuation";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type postgres from "postgres";
import { log } from "./log";

type Cell = string | number | null;
const dialect = new PgDialect();
const oslo = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Oslo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const decimal = new Intl.NumberFormat("sv-SE", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const csvTime = (value: Date | null) => (value === null ? null : oslo.format(value));
export const csvMoney = (minor: number | string | null) => (minor === null ? null : decimal.format(Number(minor) / 100));

function line(cells: readonly Cell[]) {
  return (
    cells
      .map((cell) => {
        if (cell === null) return "";
        // Keep names and notes from being interpreted as spreadsheet formulas.
        const value =
          typeof cell === "number"
            ? String(cell).replace(".", ",")
            : /^[\s]*[=+\-@]|^[\t\r\n]/.test(cell) && !/^-\d+,\d{2}$/.test(cell)
              ? "'" + cell
              : cell;
        return /[;"\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
      })
      .join(";") + "\r\n"
  );
}

export async function csvDownload<Row extends postgres.Row>(
  client: postgres.Sql,
  query: SQL,
  filename: string,
  columns: readonly string[],
  cells: (row: Row) => readonly Cell[],
) {
  const { sql, params } = dialect.sqlToQuery(query);
  const cursor = client
    .unsafe<Row[]>(sql, params as postgres.ParameterOrJSON<never>[])
    .cursor(128)
    [Symbol.asyncIterator]();
  // Start the query before sending headers so initial database errors use the route's usual error response.
  let batch = await cursor.next();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode("\uFEFF" + line(columns)));
    },
    async pull(controller) {
      try {
        if (batch.done) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(batch.value.map((row: Row) => line(cells(row))).join("")));
        batch = await cursor.next();
      } catch (error) {
        // The answer has already begun, so the member gets a file that is cut off.
        log.error("export.failed", { file: filename, err: error });
        await cursor.return?.();
        controller.error(error);
      }
    },
    async cancel() {
      await cursor.return?.();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

export const inventoryCsvColumns = [
  "Tid (Europe/Oslo)",
  "Lagertyp",
  "Inköpsvärde (SEK)",
  "Försäljningsvärde (SEK)",
  "Genomsnittligt inköpspris (SEK)",
  "Lagerstorlek",
  "Inköpspris saknas",
  "Försäljningspris saknas",
  "Mått saknas",
];

export function inventoryCsvCells(at: Date, view: InventoryView, value: InventoryFigures) {
  return [
    csvTime(at),
    inventoryViewLabels[view],
    csvMoney(value.purchaseValueMinor),
    csvMoney(value.sellingValueMinor),
    csvMoney(value.averagePurchasePriceMinor),
    value.stockSize,
    value.unknownCost,
    value.missingSellingPrice,
    value.unknownMeasurements,
  ];
}
