import { afterAll, beforeEach, expect, spyOn, test } from "bun:test";
import type { NotificationChoices } from "@klokkylen/contracts/notifications";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { memberTestApp, testDrink } from "../auth/member-test-app";
import { createSessions, localIssuer, sessionCookie } from "../auth/sessions";
import { notificationGroups } from "../db/schema";
import { testDatabase } from "../db/test-database";
import { log } from "../log";
import { sendDueGroups } from "./groups";
import type { AdminNotification, NotificationHub } from "./hub";

const client = testDatabase();
const db = drizzle({ client });
afterAll(async () => client.end());
beforeEach(async () => void (await db.delete(notificationGroups)));

function setup() {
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
  return { sent, choices, state, hub, ...memberTestApp(client, { notificationHub: hub }) };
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

/** Moves every group back in time, as if the minutes had passed. */
const pass = (minutes: number) =>
  db.update(notificationGroups).set({
    createdAt: sql`${notificationGroups.createdAt} - make_interval(mins => ${minutes})`,
    nextAttemptAt: sql`${notificationGroups.nextAttemptAt} - make_interval(mins => ${minutes})`,
  });

test("sends reports within ten minutes as one notification, and later ones in the next", async () => {
  const { hub, sent, signIn } = setup();
  const admin = await signIn({ admin: true });
  const member = await signIn();
  const drinks = [await stockDrink(admin), await stockDrink(admin), await stockDrink(admin)] as const;

  await Promise.all([report(member, drinks[0].id), report(admin, drinks[1].id)]);
  await pass(9);
  await sendDueGroups(db, hub);
  expect(sent).toEqual([]);

  await pass(1);
  await sendDueGroups(db, hub);
  expect(sent).toMatchObject([{ userIds: ["admin-1", "admin-2"], category: "empty-report", path: "/admin/reports" }]);
  expect(sent[0]!.body).toContain(drinks[0].name);
  expect(sent[0]!.body).toContain(drinks[1].name);

  await report(member, drinks[2].id);
  await pass(10);
  await sendDueGroups(db, hub);
  await sendDueGroups(db, hub);
  expect(sent.slice(1).map(({ body }) => body)).toEqual([drinks[2].name]);
});

test("notifies about wishes separately and once per product", async () => {
  const { hub, sent, signIn } = setup();
  const first = await signIn();
  const second = await signIn();
  const product = await wish(first);
  await wish(first, product);
  await wish(second, product);
  await pass(10);
  await sendDueGroups(db, hub);
  expect(sent).toMatchObject([{ category: "wish", title: "Nytt önskemål", body: "En dryck har önskats.", path: "/admin/shopping-list" }]);

  // Repeating a wish that is already counted is no news.
  await wish(first, product);
  expect(await db.select().from(notificationGroups)).toEqual([]);

  await wish(first);
  await wish(second);
  await pass(10);
  await sendDueGroups(db, hub);
  expect(sent[1]).toMatchObject({ title: "Nya önskemål", body: "2 drycker har önskats." });
});

test("leaves out what an admin has already handled", async () => {
  const { hub, sent, signIn } = setup();
  const admin = await signIn({ admin: true });
  const handled = await stockDrink(admin);
  const waiting = await stockDrink(admin);
  const resolve = async (reportId: string) =>
    expect((await admin.request(`/reports/${reportId}/resolution`, "POST", { decision: "confirmed" })).status).toBe(201);

  await resolve(await report(admin, handled.id));
  await pass(10);
  await sendDueGroups(db, hub);
  expect(sent).toEqual([]);
  expect(await db.select().from(notificationGroups)).toEqual([]);

  const other = await stockDrink(admin);
  await resolve(await report(admin, other.id));
  await report(admin, waiting.id);
  await pass(10);
  await sendDueGroups(db, hub);
  expect(sent.map(({ body }) => body)).toEqual([waiting.name]);
});

test("retries with the same key while Hub is down, and gives up after a day", async () => {
  const { hub, sent, state, signIn } = setup();
  const errors = spyOn(log, "error").mockImplementation(() => {});
  try {
    const admin = await signIn({ admin: true });
    const drink = await stockDrink(admin);
    state.down = true;
    await report(admin, drink.id);
    await pass(10);
    await sendDueGroups(db, hub);
    await sendDueGroups(db, hub);
    expect(sent).toHaveLength(1);

    state.down = false;
    await pass(10);
    await sendDueGroups(db, hub);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.idempotencyKey).toBe(sent[0]!.idempotencyKey);
    expect(await db.select().from(notificationGroups)).toEqual([]);

    await wish(admin);
    await pass(24 * 60 + 1);
    await sendDueGroups(db, hub);
    expect(sent).toHaveLength(2);
    expect(errors.mock.calls.map(([event]) => event)).toEqual(["admin_notification.failed", "admin_notification.abandoned"]);
  } finally {
    errors.mockRestore();
  }
});

test("saves reports and wishes without Hub, and keeps nothing to send", async () => {
  const { signIn } = memberTestApp(client);
  const admin = await signIn({ admin: true });
  await report(admin, (await stockDrink(admin)).id);
  await wish(admin);
  expect(await db.select().from(notificationGroups)).toEqual([]);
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
