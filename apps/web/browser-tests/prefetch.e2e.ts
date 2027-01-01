import { expect, test } from "@playwright/test";
import { signIn } from "./support";

test("the signed-in admin fetches every tab and warms managed photos without visiting the tabs", async ({ page }) => {
  await signIn(page, "admin");
  // A product photo that isn't displayed on the initial records page.
  const response = await page.request.post("/api/products", {
    data: {
      name: "000 Prefetch " + crypto.randomUUID(),
      kind: "unit",
      container: "can",
      shelf: "beer",
      barcodes: [],
      initialPrice: { effectiveDate: "2025-01-01", amountMinor: 2500 },
      purchasePriceMinor: 1200,
      photo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    },
  });
  await expect(response).toBeOK();
  const { id } = await response.json();
  const expected = [
    "/api/products/fridge",
    "/api/products",
    "/api/liquor",
    "/api/shopping-list",
    "/api/records?limit=50",
    "/api/waste?limit=50",
    "/api/representation?limit=50",
    "/api/reports",
    "/api/history?range=7",
    "/api/valuation",
  ];
  const replies = new Set<string>();
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (response.ok()) replies.add(url.pathname + url.search);
  });
  await page.goto("/admin/records");
  await expect.poll(() => expected.every((path) => replies.has(path))).toBe(true);
  await expect.poll(() => [...replies].some((path) => path.startsWith("/api/products/fridge/" + id + "/image/"))).toBe(true);
  await page.getByRole("link", { name: "Produktkatalog", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Produktkatalog" })).toBeVisible();
});

test("normal members don't load admin tabs", async ({ page }) => {
  await signIn(page, "member");
  const paths: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) paths.push(url.pathname);
  });
  const fridge = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/products/fridge");
  await page.goto("/");
  await fridge;
  await expect(page.getByRole("button", { name: "Lista", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Lista", exact: true }).click();
  // Auth, health, and the fridge (including its photos) are the only paths the member needs.
  expect(paths.filter((path) => !/^\/api\/(auth\/|health$|products\/fridge(?:\/|$))/.test(path))).toEqual([]);
});
