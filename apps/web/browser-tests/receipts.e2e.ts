import { expect, test } from "@playwright/test";
import { addDrink, signIn } from "./support";

test("compresses a receipt before API upload and requests a preview only when opened", async ({ page }) => {
  const name = "Kvitto " + crypto.randomUUID();
  await signIn(page, "admin");
  const productId = await addDrink(page, name);
  const purchase = await page.request.post("/api/stock-purchases", {
    data: {
      effectiveAt: new Date().toISOString(),
      lines: [{ productId, quantity: 1, netAmountMinor: 1200 }],
    },
  });
  await expect(purchase).toBeOK();
  const { id } = await purchase.json();
  const path = "/api/stock-purchases/" + id + "/images";
  let imageId: string | undefined;
  let uploaded: Buffer | null = null;
  let previews = 0;
  let writes = 0;
  await page.route("**" + path, (route) =>
    route.fulfill({ json: imageId ? [{ id: imageId, size: uploaded!.length, contentType: "image/jpeg" }] : [] }),
  );
  await page.route("**" + path + "/*", (route) => {
    if (route.request().method() === "PUT") {
      writes++;
      imageId = new URL(route.request().url()).pathname.split("/").at(-1);
      uploaded = route.request().postDataBuffer();
      return route.fulfill({ status: 204 });
    }
    previews++;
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
  expect(writes).toBe(1);
  expect(previews).toBe(0);
  await show.click();
  await expect.poll(() => page.getByAltText("bild 1").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
});
