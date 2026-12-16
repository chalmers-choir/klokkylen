import { expect, test } from "bun:test";
import { filtersOf, readStockRecordsSearch } from "./search";

test("stock record links choose a single view and keep scanned barcodes intact", () => {
  const record = { kind: "stock-purchase", id: "12345678-1234-1234-1234-123456789abc" } as const;
  expect(readStockRecordsSearch({ record, liquorBarcode: "00123", draft: "count" })).toEqual({ record });
  expect(readStockRecordsSearch({ record: { ...record, id: "invalid" }, liquorBarcode: " 00123 " })).toEqual({ liquorBarcode: "00123" });
  expect(readStockRecordsSearch({ liquorBarcode: "01\n23", draft: "count" })).toEqual({ draft: "count" });
  expect(readStockRecordsSearch({ draft: "unknown" })).toEqual({});
});

test("a count can return to the same Statistik range from the record or redo form", () => {
  const record = { kind: "count", id: "12345678-1234-1234-1234-123456789abc" } as const;
  const linkedCount = readStockRecordsSearch({ record, returnToStatistics: "all" });
  expect(linkedCount).toEqual({ record, returnToStatistics: "all" });
  const draft = readStockRecordsSearch({ ...filtersOf(linkedCount), draft: "count", returnToStatistics: linkedCount.returnToStatistics });
  expect(draft).toEqual({ draft: "count", returnToStatistics: "all" });
});
