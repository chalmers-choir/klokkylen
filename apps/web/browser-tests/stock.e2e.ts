import { expect, test } from "@playwright/test";
import { addDrink, addStock, signIn } from "./support";

test("a stock count survives a reload and a lost answer, and is saved once", async ({ page }) => {
  const name = "Räknad " + crypto.randomUUID();
  await signIn(page, "admin");
  const productId = await addDrink(page, name);
  await addStock(page, productId, 7);

  await page.goto("/admin/stock");
  await expect(page.getByRole("listitem").filter({ hasText: name }).getByLabel("7 st")).toBeVisible();
  await page.getByRole("button", { name: "Ny inventering" }).click();
  await page.getByRole("button", { name: "Lägg till dryck" }).click();
  await page.getByPlaceholder("Namn eller streckkod").fill(name);
  await page.getByRole("option", { name }).click();
  await page.getByLabel("Antal", { exact: true }).fill("5");
  await page.getByRole("button", { name: "Lägg till", exact: true }).click();
  await expect(page.getByLabel("Antal för " + name)).toHaveValue("5");

  await page.reload();
  await page.getByRole("button", { name: "Ny inventering" }).click();
  await expect(page.getByText("En osparad inventering har återställts från den här enheten.")).toBeVisible();
  await expect(page.getByLabel("Antal för " + name)).toHaveValue("5");
  await page.getByRole("button", { name: "Granska delinventering" }).click();

  // The count reaches the API, but the connection drops before the answer comes back.
  const saved: string[] = [];
  await page.route("**/api/stock-counts", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    // Playwright sends this request, not the browser, so it has to say itself that it comes from our own page.
    const response = await route.fetch({ headers: { ...(await route.request().allHeaders()), "sec-fetch-site": "same-origin" } });
    expect(response.ok(), await response.text()).toBe(true);
    saved.push((await response.json()).id);
    return saved.length === 1 ? route.abort() : route.fulfill({ response });
  });
  const save = page.getByRole("button", { name: "Spara delinventering" });
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: "Det gick inte att nå" })).toBeVisible();
  await save.click();
  await expect(page).toHaveURL(/\/admin\/records/);
  expect(saved).toHaveLength(2);
  expect(saved[1]).toBe(saved[0]);

  await page.goto("/admin/stock");
  await expect(page.getByRole("listitem").filter({ hasText: name }).getByLabel("5 st")).toBeVisible();
  await page.getByRole("button", { name: "Ny inventering" }).click();
  await expect(page.getByRole("button", { name: "Granska delinventering" })).toBeVisible();
  await expect(page.getByLabel("Antal för " + name)).toBeHidden();
});

test("an admin opens and empties a bottle of liquor", async ({ page }) => {
  const name = "Testrom " + crypto.randomUUID();
  await signIn(page, "admin");
  const productId = await addDrink(page, name, { kind: "liquor", volumeMl: 700, pourMl: 40 });
  await addStock(page, productId, 1);

  await page.goto("/admin/stock");
  await page.getByRole("button", { name }).click();
  const bottle = page.getByRole("dialog", { name });
  await bottle.getByRole("button", { name: "Öppna", exact: true }).click();
  await expect(bottle.getByText("Öppnad · 70 cl av 70 cl")).toBeVisible();
  await bottle.getByRole("button", { name: "Töm", exact: true }).click();
  await bottle.getByRole("button", { name: "Töm flaska" }).click();
  await expect(bottle.getByText("Tom · 0 cl av 70 cl")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: new RegExp(name) })).toContainText("Visa historik");
});

test("an admin answers a member's report that a drink is gone", async ({ page }) => {
  const name = "Rapporterad " + crypto.randomUUID();
  await signIn(page, "admin");
  const productId = await addDrink(page, name);
  await addStock(page, productId, 6);

  await signIn(page, "member");
  await page.goto("/");
  await page.getByRole("button", { name: "Visa " + name }).click();
  await page.getByRole("button", { name: "Inga kvar" }).click();
  await page.getByRole("button", { name: "Bekräfta" }).click();
  await expect(page.getByText("Drycken har rapporterats som slut och väntar på kontroll.")).toBeVisible();

  await signIn(page, "admin");
  await page.goto("/admin/reports");
  const report = page.getByRole("listitem").filter({ hasText: name });
  await report.getByRole("button", { name: "Ange antal kvar" }).click();
  await report.getByLabel("Antal kvar").fill("2");
  await report.getByRole("button", { name: "Spara antal" }).click();
  await expect(report).toBeHidden();
  await page.goto("/admin/stock");
  await expect(page.getByRole("listitem").filter({ hasText: name }).getByLabel("2 st")).toBeVisible();
});
