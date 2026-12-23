import { afterAll, expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { jsonRequest } from "~/api/request";
import { saveCatalogueProduct } from "~/catalogue/api";
import { fridgeQuery } from "~/fridge/api";
import { voidRecord } from "~/records/api";
import { signedInAsAdmin } from "../../../api/src/auth/test-access";
import { createDatabaseTestApp } from "../../../api/src/auth/test-app";
import { saveStockPurchase, stockPurchaseQuery, stockPurchasesQuery } from "./api";
import { saveStockPurchaseOptions, voidStockPurchaseOptions } from "./mutations";
import { draftLine, minorAmount, receiptAmounts } from "./receipt-draft";

const { app, close } = createDatabaseTestApp(signedInAsAdmin);
afterAll(close);

test("a receipt saved from the browser lists, reads back and stocks the fridge", async () => {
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
        name: "Discounted cans " + crypto.randomUUID(),
        kind: "unit",
        container: "can",
        shelf: "beer",
        barcodes: [],
        purchasePriceMinor: 1000,
        initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
      }),
    );
    const draft = { ...draftLine(), productId, quantity: "2", unitsPerPack: "3", exactNet: "71,03", note: "Rabatt" };
    const pantMinor = minorAmount("12,00");
    const { amounts } = receiptAmounts([{ draft, isCan: true }], pantMinor);
    const effectiveAt = new Date(Date.now() - 10_000).toISOString();

    const save = queryClient.getMutationCache().build(queryClient, saveStockPurchaseOptions(queryClient));
    const receipt = await save.execute({
      effectiveAt,
      lines: amounts.map(({ submitted }) => submitted),
      pantMinor,
      returnedPantMinor: 400,
      receiptTotalMinor: 8323,
      note: "Även snacks",
    });
    expect(receipt).toMatchObject({
      status: "saved",
      effectiveAt,
      receiptTotalMinor: 8323,
      pantMinor: 1200,
      returnedPantMinor: 400,
      note: "Även snacks",
      lines: [{ productId, quantity: 2, unitsPerPack: 3, netAmountMinor: 7103, pantMinor: 0, note: "Rabatt" }],
      movements: [{ productId, quantity: 6, balanceBefore: 0, balanceAfter: 6 }],
    });
    expect(await queryClient.fetchQuery({ ...stockPurchaseQuery(receipt.id), staleTime: 0 })).toEqual(receipt);
    expect((await queryClient.fetchInfiniteQuery(stockPurchasesQuery)).pages.flat()).toContainEqual({
      id: receipt.id,
      status: "saved",
      effectiveAt,
      recordedAt: receipt.recordedAt,
      supplier: null,
    });
    expect((await queryClient.fetchQuery(fridgeQuery)).find(({ id }) => id === productId)).toMatchObject({ availability: "In stock" });

    const later = new Date(Date.now() + 10 * 60_000).toISOString();
    await expect(saveStockPurchase({ effectiveAt: later, lines: [{ productId, quantity: 1, netAmountMinor: 100 }] })).rejects.toMatchObject(
      { status: 400, code: "FUTURE_EFFECTIVE_TIME", message: expect.stringContaining("fem minuter") },
    );
    // Liquor arrives as bottles of the product's volume, so a liquor product can't be registered without one.
    await expect(
      saveCatalogueProduct(
        "",
        jsonRequest("POST", {
          name: "Sprit " + crypto.randomUUID(),
          kind: "liquor",
          barcodes: [],
          purchasePriceMinor: 1000,
          initialPrice: { amountMinor: 0, effectiveDate: "2025-01-01" },
        }),
      ),
    ).rejects.toMatchObject({ status: 400, message: "Ange flaskans volym." });

    const voidPurchase = queryClient.getMutationCache().build(queryClient, voidStockPurchaseOptions(queryClient));
    expect(await voidPurchase.execute({ id: receipt.id, reason: "Fel kvitto" })).toMatchObject({
      id: receipt.id,
      kind: "stock-purchase",
      status: "void",
      voidReason: "Fel kvitto",
    });
    expect(await queryClient.fetchQuery(stockPurchaseQuery(receipt.id))).toMatchObject({
      status: "void",
      voidReason: "Fel kvitto",
      movements: [],
    });
    await expect(voidRecord(receipt.id, { reason: "Igen" })).rejects.toMatchObject({
      status: 409,
      code: "RECORD_ALREADY_VOID",
      message: "Händelsen är redan makulerad.",
    });
    expect((await queryClient.fetchQuery(fridgeQuery)).find(({ id }) => id === productId)).toMatchObject({ availability: "Sold out" });
  } finally {
    queryClient.clear();
    fetch.mockRestore();
  }
});
