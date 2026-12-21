import { expect, test } from "@playwright/test";

test("admin buys, counts and writes off drinks, voids the waste, then a member reports the drink empty", async ({ page }) => {
  const name = "Testöl " + crypto.randomUUID();
  const button = (name: string) => page.getByRole("button", { name, exact: true }).click();
  async function login(role: "admin" | "member") {
    const response = await page.request.post("/api/auth/dev/sign-in", { data: { role } });
    await expect(response).toBeOK();
  }
  async function pickDrink() {
    await page.getByPlaceholder("Namn eller streckkod").fill(name);
    await page.getByRole("option", { name }).click();
  }
  async function save(path: string, label: string) {
    const pending = page.waitForResponse((r) => r.url().endsWith("/api/" + path) && r.request().method() === "POST");
    await button(label);
    const response = await pending;
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  }
  await login("admin");
  const product = await page.request.post("/api/products", {
    data: {
      name,
      kind: "unit",
      container: "can",
      shelf: "beer",
      barcodes: [],
      purchasePriceMinor: 1200,
      initialPrice: { effectiveDate: "2025-01-01", amountMinor: 2500 },
    },
  });
  await expect(product).toBeOK();
  const { id: productId } = await product.json();
  await test.step("Register Inköp", async () => {
    await page.goto("/admin/stock");
    await button("Registrera inköp");
    await button("Lägg till dryck");
    await pickDrink();
    await page.getByLabel("Antal", { exact: true }).fill("7");
    await button("Lägg till");
    const purchase = await save("stock-purchases", "Spara inköp");
    expect(purchase.lines).toMatchObject([{ productId, quantity: 7 }]);
  });
  await test.step("Review and save a partial stock count", async () => {
    await page.goto("/admin/stock");
    await button("Ny inventering");
    await button("Lägg till dryck");
    await pickDrink();
    await page.getByLabel("Antal", { exact: true }).fill("5");
    await button("Lägg till");
    await button("Granska delinventering");
    const count = await save("stock-counts", "Spara delinventering");
    expect(count.items).toMatchObject([{ productId, quantity: 5, expectedQuantity: 7 }]);
  });
  const waste = await test.step("Write off waste", async () => {
    await page.goto("/admin/write-offs");
    await button("Nytt svinn");
    await page.getByLabel("Orsak").click();
    await page.getByRole("option", { name: "Trasig" }).click();
    await pickDrink();
    const quantity = page.getByLabel("Antal", { exact: true });
    await quantity.fill("3");
    await button("Lägg till dryck");
    await expect(quantity).toHaveCount(2);
    await button("Ta bort rad 2");
    await expect(quantity).toHaveValue("3");
    return save("waste", "Spara svinn");
  });
  await test.step("Void the waste record", async () => {
    await page.goto("/admin/records");
    await page.getByRole("button", { name: "Svinn " + name }).click();
    await button("Makulera");
    await page.getByLabel("Anledning").fill("Fel dryck");
    await save("records/" + waste.id + "/void", "Makulera");
    const record = await page.request.get("/api/records/" + waste.id);
    expect(await record.json()).toMatchObject({ status: "void", voidReason: "Fel dryck" });
  });
  await test.step("Report an empty drink as a member", async () => {
    await page.context().clearCookies();
    await login("member");
    await page.goto("/");
    await button("Visa " + name);
    await button("Inga kvar");
    await button("Bekräfta");
    await expect(page.getByText("Drycken har rapporterats som slut och väntar på kontroll.")).toBeVisible();
  });
});
