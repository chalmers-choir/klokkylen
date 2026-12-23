import { expect, spyOn, test } from "bun:test";
import type { StockCount } from "@klokkylen/contracts/stock-counts";
import { QueryClient } from "@tanstack/react-query";
import { saveStockCount, stockCountQuery } from "./api";

function stockCount(id: string, time: string): StockCount {
  return {
    id,
    status: "saved",
    effectiveAt: time,
    recordedAt: time,
    partial: true,
    fromReport: false,
    accountId: null,
    savedBy: null,
    backdatingReason: null,
    voidedAt: null,
    voidedBy: null,
    voidReason: null,
    note: null,
    report: null,
    items: [
      {
        productId: crypto.randomUUID(),
        productName: "Öl",
        quantity: 1,
        note: null,
        expectedQuantity: 2,
        difference: -1,
        openingStock: false,
        unitCostMinor: 1000,
        unknownCost: false,
      },
    ],
    bottles: [],
    movements: [],
  };
}

test("a malformed successful save keeps the operation key for the retry", async () => {
  const time = "2026-12-09T09:00:00.000Z";
  const body = { effectiveAt: time, partial: true, items: [{ productId: crypto.randomUUID(), quantity: 2 }] };
  const saved = stockCount(crypto.randomUUID(), time);
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ...saved, recordedAt: "yesterday" }, { status: 201 }))
    .mockResolvedValueOnce(Response.json(saved, { status: 201 }));
  try {
    expect(await saveStockCount(body).catch((error: unknown) => error)).toMatchObject({ status: 502, code: "INVALID_RESPONSE" });
    expect(await saveStockCount(body)).toEqual(saved);
    const operationKeys = fetch.mock.calls.map(([request]) => (request as Request).headers.get("Idempotency-Key"));
    expect(operationKeys).toHaveLength(2);
    expect(operationKeys[0]).toEqual(expect.any(String));
    expect(operationKeys[1]).toBe(operationKeys[0]);
  } finally {
    fetch.mockRestore();
  }
});

test("malformed count data does not replace a cached stock count", async () => {
  const detail = stockCount(crypto.randomUUID(), "2026-12-09T09:00:00.000Z");
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(detail))
    .mockResolvedValueOnce(Response.json({ ...detail, items: [{ ...detail.items[0], difference: "1" }] }));
  const queryClient = new QueryClient();
  const query = stockCountQuery(detail.id);
  try {
    expect(await queryClient.fetchQuery(query)).toEqual(detail);
    expect(await queryClient.fetchQuery({ ...query, staleTime: 0 }).catch((error: unknown) => error)).toMatchObject({
      status: 502,
      code: "INVALID_RESPONSE",
    });
    expect(queryClient.getQueryData(query.queryKey)).toEqual(detail);
  } finally {
    queryClient.clear();
    fetch.mockRestore();
  }
});
