import { afterAll, expect, spyOn, test } from "bun:test";
import type { NotificationChoices } from "@klokkylen/contracts/notifications";
import { drizzle } from "drizzle-orm/postgres-js";
import { memberTestApp, testDrink } from "../auth/member-test-app";
import { createSessions, localIssuer, sessionCookie } from "../auth/sessions";
import { testDatabase } from "../db/test-database";
import { log } from "../log";
import { groupNotifications } from "./groups";
import type { AdminNotification, NotificationHub } from "./hub";

const client = testDatabase();
const db = drizzle({ client });
afterAll(async () => client.end());

function setup(windowMs?: number) {
  const sent: (AdminNotification & { userIds: string[] })[] = [];
  const choices = new Map<string, NotificationChoices>();
  const state = { down: false };
  const hub: NotificationHub = {
    settingsUrl: "https://hub.test/me/settings",
    adminIds: async () => ["admin-1", "admin-2"],
    async notify(userIds, notification) {
      sent.push({ userIds, ...notification });
      if (state.down) throw new Error("CSK Hub answered 503");
    },
    readChoices: async (userId) => choices.get(userId) ?? { "empty-report": false, wish: false },
    saveChoices: async (userId, chosen) => void choices.set(userId, chosen),
  };
  const groups = groupNotifications(db, hub, windowMs);
  return { sent, choices, state, hub, groups, ...memberTestApp(client, { notifications: { hub, groups } }) };
}

type Member = Awaited<ReturnType<ReturnType<typeof setup>["signIn"]>>;

async function stockDrink(admin: Member) {
  const drink = testDrink();
  const { id } = await (await admin.request("/products", "POST", drink)).json();
  const purchase = await admin.request("/stock-purchases", "POST", {
    effectiveAt: new Date(Date.now() - 1000).toISOString(),
    lines: [{ productId: id, quantity: 8, netAmountMinor: 8000 }],
  });
  expect(purchase.status).toBe(201);
  return { id: id as string, name: drink.name };
}

async function report(member: Member, productId: string) {
  const response = await member.request(`/products/fridge/${productId}/empty-report`, "POST");
  expect(response.status).toBe(201);
  return (await response.json()).id as string;
}

let productNumber = Date.now();
async function wish(member: Member, number = ++productNumber) {
  const productUrl = `https://www.systembolaget.se/produkt/ol/test-${number}/`;
  expect((await member.request("/wishes/submit", "POST", { productUrl })).status).toBe(201);
  return number;
}

test("sends reports within the window as one notification, and later ones in the next", async () => {
  const { groups, sent, signIn } = setup();
  const admin = await signIn({ admin: true });
  const member = await signIn();
  const drinks = [await stockDrink(admin), await stockDrink(admin), await stockDrink(admin)] as const;

  await Promise.all([report(member, drinks[0].id), report(admin, drinks[1].id)]);
  expect(sent).toEqual([]);
  await groups.flush();
  expect(sent).toMatchObject([{ userIds: ["admin-1", "admin-2"], category: "empty-report", path: "/admin/reports" }]);
  expect(sent[0]!.body).toContain(drinks[0].name);
  expect(sent[0]!.body).toContain(drinks[1].name);

  await report(member, drinks[2].id);
  await groups.flush();
  await groups.flush();
  expect(sent.slice(1).map(({ body }) => body)).toEqual([drinks[2].name]);
  expect(sent[1]!.idempotencyKey).not.toBe(sent[0]!.idempotencyKey);
});

test("sends by itself when the window ends", async () => {
  const { sent, signIn } = setup(20);
  await wish(await signIn());
  for (let attempt = 0; !sent.length && attempt < 100; attempt++) await Bun.sleep(10);
  expect(sent).toHaveLength(1);
});

test("notifies about wishes separately and once per product", async () => {
  const { groups, sent, signIn } = setup();
  const first = await signIn();
  const second = await signIn();
  const product = await wish(first);
  await wish(second, product);
  await groups.flush();
  expect(sent).toMatchObject([{ category: "wish", title: "Nytt önskemål", body: "En dryck har önskats.", path: "/admin/shopping-list" }]);

  // Repeating a wish that is already counted is no news.
  await wish(first, product);
  await groups.flush();
  expect(sent).toHaveLength(1);

  await wish(first);
  await wish(second);
  await groups.flush();
  expect(sent[1]).toMatchObject({ title: "Nya önskemål", body: "2 drycker har önskats." });
});

test("leaves out what an admin has already handled", async () => {
  const { groups, sent, signIn } = setup();
  const admin = await signIn({ admin: true });
  const handled = await report(admin, (await stockDrink(admin)).id);
  expect((await admin.request(`/reports/${handled}/resolution`, "POST", { decision: "confirmed" })).status).toBe(201);
  await groups.flush();
  expect(sent).toEqual([]);

  const waiting = await stockDrink(admin);
  const other = await report(admin, (await stockDrink(admin)).id);
  await report(admin, waiting.id);
  expect((await admin.request(`/reports/${other}/resolution`, "POST", { decision: "confirmed" })).status).toBe(201);
  await groups.flush();
  expect(sent.map(({ body }) => body)).toEqual([waiting.name]);
});

test("logs a notification Hub refuses and doesn't send it again", async () => {
  const { groups, sent, state, signIn } = setup();
  const errors = spyOn(log, "error").mockImplementation(() => {});
  try {
    state.down = true;
    await wish(await signIn());
    await groups.flush();
    state.down = false;
    await groups.flush();
    expect(sent).toHaveLength(1);
    expect(errors.mock.calls.map(([event]) => event)).toEqual(["admin_notification.failed"]);
  } finally {
    errors.mockRestore();
  }
});

test("saves reports and wishes without Hub, and offers no choices", async () => {
  const { signIn } = memberTestApp(client);
  const admin = await signIn({ admin: true });
  await report(admin, (await stockDrink(admin)).id);
  await wish(admin);
  expect(await (await admin.request("/notification-settings")).json()).toEqual({ settings: null });
  expect((await admin.request("/notification-settings", "PUT", { "empty-report": true, wish: true })).status).toBe(409);
});

test("lets each admin choose for themselves, with everything off at first", async () => {
  const { choices, hub, signIn } = setup();
  const admin = await signIn({ admin: true });
  const settings = async () => (await admin.request("/notification-settings")).json();
  const off = { "empty-report": false, wish: false };
  expect(await settings()).toEqual({ settings: { choices: off, hubSettingsUrl: hub.settingsUrl } });

  const chosen = { "empty-report": true, wish: false };
  expect((await admin.request("/notification-settings", "PUT", chosen)).status).toBe(200);
  expect(await settings()).toMatchObject({ settings: { choices: chosen } });
  expect([...choices]).toEqual([[admin.subject, chosen]]);

  expect((await admin.request("/notification-settings", "PUT", { wish: true })).status).toBe(400);
  expect((await (await signIn()).request("/notification-settings", "PUT", chosen)).status).toBe(403);
});

test("offers no choices to local development accounts, which Hub doesn't know", async () => {
  const { app } = setup();
  const { token } = await createSessions(db).issue({ issuer: localIssuer, subject: "admin", displayName: "Lokal admin", admin: true });
  const response = await app.request("/api/notification-settings", { headers: { Cookie: `${sessionCookie(false)}=${token}` } });
  expect(await response.json()).toEqual({ settings: null });
});
