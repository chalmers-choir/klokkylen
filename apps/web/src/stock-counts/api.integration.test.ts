import { afterAll, expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { ApiError, jsonRequest } from "~/api/request";
import { saveCatalogueProduct } from "~/catalogue/api";
import { createDatabaseTestApp } from "../../../api/src/auth/test-app";
import type { AdminAccess } from "../../../api/src/auth/viewer";
import { expectedStockQuery, saveStockCount, stockCountQuery, stockCountsQuery } from "./api";
import { saveStockCountOptions, voidStockCountOptions } from "./mutations";

let access: AdminAccess = "granted";
const { app, close } = createDatabaseTestApp({
  resolveViewer: async () => ({ accountId: null, name: "Test admin", adminAccess: async () => access }),
});
afterAll(close);

test("the browser queries and mutations share the live Stock count contract", async () => {
  const fetch = spyOn(globalThis, "fetch");
  fetch.mockImplementation(
    Object.assign((input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(app.request(String(input), init)), {
      preconnect: globalThis.fetch.preconnect,
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    const { id: productId } = await saveCatalogueProduct(
      "",
      jsonRequest("POST", {
        name: "Stock count HTTP " + crypto.randomUUID(),
        kind: "unit",
        container: "can",
        shelf: "beer",
        barcodes: [],
        purchasePriceMinor: 1000,
        initialPrice: { amountMinor: 1000, effectiveDate: "2025-01-01" },
      }),
    );
    const items = [{ productId, quantity: 5, note: "Reserv", openingUnitCostMinor: 900 }];
    const effectiveAt = new Date(Date.now() - 3_600_000).toISOString();
    const expected = expectedStockQuery(effectiveAt);
    expect((await queryClient.fetchQuery(expected)).find(({ id }) => id === productId)?.expectedStock).toBeNull();

    const save = queryClient.getMutationCache().build(queryClient, saveStockCountOptions(queryClient));
    const saved = await save.execute({ effectiveAt, partial: true, items });
    expect(saved).toMatchObject({
      effectiveAt,
      status: "saved",
      partial: true,
      items: [{ productId, quantity: 5, note: "Reserv", openingStock: true, unitCostMinor: 900, unknownCost: false }],
    });
    expect((await queryClient.fetchInfiniteQuery(stockCountsQuery)).pages.flat()).toContainEqual({
      id: saved.id,
      status: "saved",
      effectiveAt,
      recordedAt: saved.recordedAt,
      partial: true,
      fromReport: false,
    });
    expect((await queryClient.fetchQuery(expectedStockQuery(undefined))).find(({ id }) => id === productId)?.expectedStock).toBe(5);
    expect(await queryClient.fetchQuery(stockCountQuery(saved.id))).toEqual(saved);

    const voidCount = queryClient.getMutationCache().build(queryClient, voidStockCountOptions(queryClient));
    await voidCount.execute({ id: saved.id, reason: "Räknade fel hylla" });
    expect(await queryClient.fetchQuery(stockCountQuery(saved.id))).toMatchObject({
      status: "void",
      voidReason: "Räknade fel hylla",
      items: [{ quantity: 5, expectedQuantity: null }],
    });
    expect(await saveStockCount({ partial: true, items: [{ productId, quantity: -1 }] }).catch((error: unknown) => error)).toMatchObject({
      status: 400,
      code: "INVALID_INPUT",
    });

    access = "denied";
    await expect(saveStockCount({ partial: true, items })).rejects.toThrow("Bara Klokkylens administratörer");
    access = "renewal-required";
    await expect(saveStockCount({ partial: true, items })).rejects.toThrow("Förnya den");
    access = "granted";
    const missing = await queryClient.fetchQuery(stockCountQuery(crypto.randomUUID())).catch((error: unknown) => error);
    expect(missing).toBeInstanceOf(ApiError);
    expect(missing).toMatchObject({ status: 404, code: "NOT_FOUND" });
  } finally {
    queryClient.clear();
    access = "granted";
    fetch.mockRestore();
  }
});
