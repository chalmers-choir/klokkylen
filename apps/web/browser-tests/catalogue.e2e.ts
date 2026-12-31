import { devices, expect, test } from "@playwright/test";
import { addDrink, signIn } from "./support";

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
  const source = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 1600;
    canvas.getContext("2d")!.fillRect(0, 0, 800, 1600);
    return canvas.toDataURL().split(",")[1]!;
  });
  await page
    .getByLabel("Eller välj en bildfil")
    .setInputFiles({ name: "drink.png", mimeType: "image/png", buffer: Buffer.from(source, "base64") });
  await expect(page.getByAltText("Förhandsvisning av produktbild")).toHaveJSProperty("naturalHeight", 1024);
  await page.getByRole("button", { name: "Skapa produkt" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  const context = await browser.newContext(phone);
  const member = await context.newPage();
  await member.goto("/");
  await member.getByRole("button", { name: "Lokal medlem" }).tap();
  const drink = member.getByRole("button", { name: "Visa " + name });
  await drink.tap();
  const details = member.getByRole("dialog", { name });
  await expect(details.locator("img")).toHaveJSProperty("naturalHeight", 1024);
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

test("saving a pasted link automatically imports a private copy", async ({ page }) => {
  await signIn(page, "admin");
  const name = "Bild " + crypto.randomUUID();
  const id = await addDrink(page, name);
  const url = "https://shop.example/drink";
  const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  await page.route("**/api/products/import-photo", (route) => {
    expect(route.request().postDataJSON()).toEqual({ url });
    return route.fulfill({ json: { photo } });
  });
  await page.goto("/admin/products?product=" + id + "&action=edit");
  await page.getByLabel("Bildlänk eller produktsida").fill(url);
  await page.getByRole("button", { name: "Spara uppgifter" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  const response = await page.request.get("/api/products?q=" + encodeURIComponent(name));
  const [drink] = (await response.json()).products;
  expect(drink.imageUrl).toMatch(new RegExp("^/api/products/fridge/" + id + "/image/"));
  expect((await (await page.request.get(drink.imageUrl)).body()).toString("base64")).toBe(photo.split(",")[1]);
});
