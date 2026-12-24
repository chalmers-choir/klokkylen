import { devices, expect, test } from "@playwright/test";

const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];

test("an admin adds a drink, and a member finds it on their phone", async ({ page, browser }) => {
  const name = "Ny cider " + crypto.randomUUID();
  await page.goto("/admin/products");
  await page.getByRole("button", { name: "Lokal admin" }).click();
  await page.getByRole("link", { name: "Ny produkt" }).click();
  await page.getByLabel("Namn", { exact: true }).fill(name);
  await page.getByLabel("Volym (cl)").fill("33");
  await page.getByLabel("Alkoholhalt (%)").fill("4,5");
  await page.getByLabel("Hyllplan").click();
  await page.getByRole("option", { name: "Cider" }).click();
  await page.getByLabel("Förvalt inköpspris (SEK)").fill("12,50");
  await page.getByLabel("Försäljningspris (SEK)").fill("20");
  await page.getByRole("button", { name: "Skapa produkt" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  const context = await browser.newContext(phone);
  const member = await context.newPage();
  await member.goto("/");
  await member.getByRole("button", { name: "Lokal medlem" }).tap();
  await member.getByRole("button", { name: "Visa " + name }).tap();
  const details = member.getByRole("dialog", { name });
  await expect(details).toContainText("20,00 SEK");
  await expect(details).toContainText("Slut");
  // Nothing may push the page sideways.
  expect(await member.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  // Admin pages send a member back to the fridge.
  await member.goto("/admin/stock");
  await expect(member).toHaveURL("/");
  await expect(member.getByRole("button", { name: "Visa " + name })).toBeVisible();
  await context.close();
});
