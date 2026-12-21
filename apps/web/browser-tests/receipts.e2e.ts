import { expect, test } from "@playwright/test";

test("compresses a receipt before direct upload and requests a preview only when opened", async ({ page }) => {
  const name = "Kvitto " + crypto.randomUUID();
  await expect(await page.request.post("/api/auth/dev/sign-in", { data: { role: "admin" } })).toBeOK();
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
  const { id: productId } = await product.json();
  const purchase = await page.request.post("/api/stock-purchases", {
    data: {
      effectiveAt: new Date().toISOString(),
      lines: [{ productId, quantity: 1, netAmountMinor: 1200 }],
    },
  });
  await expect(purchase).toBeOK();
  const { id } = await purchase.json();
  const path = "/api/stock-purchases/" + id + "/images";
  const ticket = { id: crypto.randomUUID(), url: "https://storage.test/receipt" };
  let uploaded: Buffer | null = null;
  let published = false;
  let previews = 0;
  await page.route("**" + path, (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({ id: ticket.id, action: "finish" });
      published = true;
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: published ? [{ id: ticket.id, size: uploaded!.length, contentType: "image/jpeg" }] : [] });
  });
  await page.route("**" + path + "/upload", (route) => route.fulfill({ json: ticket }));
  await page.route("**" + path + "/" + ticket.id, (route) => {
    previews++;
    return route.fulfill({ json: ticket });
  });
  await page.route(ticket.url, (route) => {
    if (route.request().method() === "PUT") {
      uploaded = route.request().postDataBuffer();
      return route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" } });
    }
    return route.fulfill({ body: uploaded!, contentType: "image/jpeg" });
  });
  await page.goto("/admin/records");
  await page.getByRole("button", { name: "Inköp " + name }).click();
  const source = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1400;
    canvas.height = 2800;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1400, 2800);
    ctx.fillStyle = "black";
    ctx.font = "38px monospace";
    for (let i = 1; i < 54; i++) ctx.fillText("Kaffe   123456789    3 x 25,90    77,70 kr", 40, i * 50);
    return canvas.toDataURL().split(",")[1]!;
  });
  const buffer = Buffer.from(source, "base64");
  expect(buffer.length).toBeGreaterThan(150000);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Lägg till bild" }).click();
  await (await chooser).setFiles({ name: "kvitto.png", mimeType: "image/png", buffer });
  const show = page.getByRole("button", { name: "Visa bild 1" });
  await expect(show).toBeVisible();
  expect(uploaded!.length).toBeLessThanOrEqual(150000);
  expect(previews).toBe(0);
  await show.click();
  await expect.poll(() => page.getByAltText("bild 1").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
});
