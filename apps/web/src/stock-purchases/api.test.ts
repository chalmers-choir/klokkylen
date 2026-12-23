import { expect, spyOn, test } from "bun:test";
import type { StockPurchase } from "@klokkylen/contracts/stock-purchases";
import { QueryClient } from "@tanstack/react-query";
import { saveStockPurchase, stockPurchaseQuery } from "./api";

const time = "2026-12-09T09:00:00.000Z";
const productId = crypto.randomUUID();
const saved: StockPurchase = {
  id: crypto.randomUUID(),
  status: "saved",
  effectiveAt: time,
  recordedAt: time,
  supplier: null,
  accountId: null,
  savedBy: null,
  backdatingReason: null,
  voidedAt: null,
  voidedBy: null,
  voidReason: null,
  receiptTotalMinor: null,
  pantMinor: null,
  returnedPantMinor: 0,
  note: null,
  lines: [{ id: crypto.randomUUID(), productId, quantity: 2, unitsPerPack: null, netAmountMinor: 2000, pantMinor: 400, note: null }],
  movements: [
    { productId, bottleId: null, quantity: 2, unitCostMinor: 1000, balanceBefore: 0, balanceAfter: 2, averageCostAfterMinor: 1000 },
  ],
};

test("a malformed successful save keeps the operation key for the retry", async () => {
  const body = { effectiveAt: time, lines: [{ productId, quantity: 2, netAmountMinor: 2000 }] };
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ...saved, movements: [{ ...saved.movements[0], balanceAfter: "2" }] }, { status: 201 }))
    .mockResolvedValueOnce(Response.json(saved, { status: 201 }));
  try {
    expect(await saveStockPurchase(body).catch((error: unknown) => error)).toMatchObject({ status: 502, code: "INVALID_RESPONSE" });
    expect(await saveStockPurchase(body)).toEqual(saved);
    const operationKeys = fetch.mock.calls.map(([request]) => (request as Request).headers.get("Idempotency-Key"));
    expect(operationKeys).toEqual([expect.any(String), operationKeys[0]]);
  } finally {
    fetch.mockRestore();
  }
});

test("a malformed receipt does not replace a cached Inköp", async () => {
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(saved))
    .mockResolvedValueOnce(Response.json({ ...saved, effectiveAt: "yesterday" }));
  const queryClient = new QueryClient();
  const query = stockPurchaseQuery(saved.id);
  try {
    expect(await queryClient.fetchQuery(query)).toEqual(saved);
    expect(await queryClient.fetchQuery({ ...query, staleTime: 0 }).catch((error: unknown) => error)).toMatchObject({
      status: 502,
      code: "INVALID_RESPONSE",
    });
    expect(queryClient.getQueryData(query.queryKey)).toEqual(saved);
  } finally {
    queryClient.clear();
    fetch.mockRestore();
  }
});
