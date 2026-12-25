import { expect, test } from "@playwright/test";
import { signIn } from "./support";

test.use({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });

test("the menu stays clear of the status bar and home indicator on an iPhone", async ({ page }) => {
  const insets = { top: 59, bottom: 34 };
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Emulation.setSafeAreaInsetsOverride", { insets });
  await signIn(page, "admin");
  await page.goto("/admin/stock");

  // Chromium applies the insets either way, but iOS reports 0 without this.
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);

  const menu = page.getByRole("navigation", { name: "Huvudmeny" });
  const tab = await menu.getByRole("link", { name: "Lager" }).boundingBox();
  const bar = await menu.boundingBox();
  expect(tab!.y + tab!.height).toBeLessThanOrEqual(852 - insets.bottom);
  expect(bar!.y + bar!.height).toBe(852);

  const brand = await page.getByRole("link", { name: "Klokkylen" }).boundingBox();
  expect(brand!.y).toBeGreaterThanOrEqual(insets.top);

  await menu.getByRole("button", { name: "Mer" }).tap();
  const theme = page.getByRole("dialog", { name: "Mer" }).getByRole("group", { name: "Utseende" });
  // Waits for the sheet to finish sliding up.
  await expect
    .poll(async () => (await theme.boundingBox())!.y + (await theme.boundingBox())!.height)
    .toBeLessThanOrEqual(852 - insets.bottom);
});
