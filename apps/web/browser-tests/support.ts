import { expect, type Page } from "@playwright/test";

/** Signs in without the page. catalogue.e2e.ts covers the sign-in page itself. */
export async function signIn(page: Page, role: "admin" | "member") {
  await expect(await page.request.post("/api/auth/dev/sign-in", { data: { role } })).toBeOK();
}

type Drink = { kind: "unit"; container: "can"; shelf: "beer" } | { kind: "liquor"; volumeMl: number; pourMl: number };

/** Adds a drink to the catalogue as the signed-in admin and returns its id. The tests share a database, so use a unique name. */
export async function addDrink(page: Page, name: string, drink: Drink = { kind: "unit", container: "can", shelf: "beer" }) {
  const response = await page.request.post("/api/products", {
    data: {
      name,
      ...drink,
      barcodes: [],
      purchasePriceMinor: 1200,
      initialPrice: { effectiveDate: "2025-01-01", amountMinor: 2500 },
    },
  });
  await expect(response).toBeOK();
  const { id }: { id: string } = await response.json();
  return id;
}

/** Receives stock as the signed-in admin. */
export async function addStock(page: Page, productId: string, quantity: number) {
  const response = await page.request.post("/api/stock-purchases", {
    data: { effectiveAt: new Date().toISOString(), lines: [{ productId, quantity, netAmountMinor: quantity * 1200 }] },
  });
  await expect(response).toBeOK();
}
