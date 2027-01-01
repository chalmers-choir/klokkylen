import { expect, test } from "@playwright/test";
import { addStock, signIn } from "./support";

const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

for (const mobile of [false, true]) {
  test(`product pictures have stable pastel silhouettes while loading (${mobile ? "mobile" : "desktop"})`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 393, height: 852 } : { width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: mobile ? "reduce" : "no-preference", colorScheme: mobile ? "dark" : "light" });
    await signIn(page, "admin");
    const prefix = "Art " + crypto.randomUUID();
    async function add(label: string, container: "can" | "bottle", image: boolean) {
      const name = prefix + " " + label;
      const response = await page.request.post("/api/products", {
        data: {
          name,
          kind: "unit",
          container,
          shelf: "beer",
          barcodes: [],
          purchasePriceMinor: 1200,
          initialPrice: { effectiveDate: "2025-01-01", amountMinor: 2500 },
          ...(image ? { photo } : {}),
        },
      });
      await expect(response).toBeOK();
      const { id } = await response.json();
      await addStock(page, id, 5);
      return { id, name };
    }

    const slowCan = await add("Can", "can", true);
    const slowBottle = await add("Bottle", "bottle", true);
    const missing = await add("Missing", "bottle", false);
    const failed = await add("Failed", "can", true);
    let releaseImages!: () => void;
    const gate = new Promise<void>((resolve) => (releaseImages = resolve));
    await page.route("**/api/products/fridge/*/image/*", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.includes(failed.id)) return route.fulfill({ status: 404 });
      if (path.includes(slowCan.id) || path.includes(slowBottle.id)) await gate;
      await route.continue();
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const art = (name: string) =>
      page
        .locator(".fridge-slot")
        .filter({ has: page.getByRole("button", { name: "Visa " + name, exact: true }) })
        .locator("[data-product-art]");
    const can = art(slowCan.name);
    const bottle = art(slowBottle.name);
    const missingArt = art(missing.name);
    const failedArt = art(failed.name);
    try {
      await expect(can).toHaveAttribute("data-product-art", "loading");
      await expect(bottle).toHaveAttribute("data-product-art", "loading");
      await expect(can.locator("svg")).toHaveAttribute("viewBox", "0 0 40 72");
      await expect(bottle.locator("svg")).toHaveAttribute("viewBox", "0 0 40 92");
      await expect(can.locator("img")).toHaveCSS("opacity", "0");
      await expect(can.locator("svg")).toHaveCSS("animation-name", mobile ? "none" : "pulse");
      await expect(bottle.locator("svg")).toHaveCSS("animation-name", mobile ? "none" : "pulse");
      await expect(missingArt).toHaveAttribute("data-product-art", "missing");
      await expect(missingArt.locator("svg")).toHaveCSS("animation-name", "none");
      await expect(failedArt).toHaveAttribute("data-product-art", "failed");
      await expect(failedArt.locator("svg")).toHaveCSS("animation-name", "none");
      const before = await can.boundingBox();
      const missingColor = await missingArt.locator("svg").evaluate((svg) => getComputedStyle(svg).color);
      const failedColor = await failedArt.locator("svg").evaluate((svg) => getComputedStyle(svg).color);
      releaseImages();
      await expect(can).toHaveAttribute("data-product-art", "ready");
      // The lazy bottle may be on an off-screen shelf: bring it into view.
      await bottle.scrollIntoViewIfNeeded();
      await expect(bottle).toHaveAttribute("data-product-art", "ready");
      await expect(can.locator("svg")).toHaveCount(0);
      await expect(can.locator("img")).toHaveCSS("opacity", "1");
      const after = await can.boundingBox();
      expect(after?.width).toBe(before?.width);
      expect(after?.height).toBe(before?.height);
      await page.getByRole("button", { name: "Lista", exact: true }).click();
      const listArt = page
        .locator("li")
        .filter({ has: page.getByRole("button", { name: "Visa " + missing.name, exact: true }) })
        .locator("[data-product-art]");
      await expect(listArt.locator("svg")).toHaveCSS("color", missingColor);
      await page.goto("/admin/products");
      const catalogueArt = page.getByRole("link", { name: new RegExp(failed.name) }).locator("[data-product-art]");
      await expect(catalogueArt).toHaveAttribute("data-product-art", "failed");
      await expect(catalogueArt.locator("svg").first()).toHaveCSS("color", failedColor);
      await expect(catalogueArt.getByText("Produktbilden kunde inte läsas in")).toHaveCount(1);
    } finally {
      releaseImages();
    }
  });
}
