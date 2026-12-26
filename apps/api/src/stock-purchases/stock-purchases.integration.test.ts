import { afterAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import type { FridgeDrink } from "@klokkylen/contracts/catalogue";
import type { StockPurchase, StockPurchaseSummary } from "@klokkylen/contracts/stock-purchases";
import { drizzle } from "drizzle-orm/postgres-js";
import { createApp } from "../app";
import { memberTestApp } from "../auth/member-test-app";
import { signedInAsAdmin } from "../auth/test-access";
import { testDatabase } from "../db/test-database";
import { cleanReceipts, receiptStorage } from "./receipt-storage";

const client = testDatabase();
const app = createApp(client, signedInAsAdmin);
afterAll(async () => client.end());

function request(path: string, method = "GET", body?: unknown, key?: string) {
  return app.request("/api" + path, {
    method,
    headers: { "Content-Type": "application/json", ...(key && { "Idempotency-Key": key }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function register(container: "can" | "bottle" = "can") {
  const name = "Stock purchase beer " + crypto.randomUUID();
  const response = await request("/products", "POST", {
    name,
    kind: "unit",
    container,
    shelf: "beer",
    barcodes: [],
    purchasePriceMinor: 1000,
    initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
  });
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  return { id, name };
}

async function fridgeDrink(id: string) {
  const member = await memberTestApp(client).signIn();
  const response = await member.request("/products/fridge");
  expect(response.status).toBe(200);
  return ((await response.json()) as FridgeDrink[]).find((drink) => drink.id === id);
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

test("saving an Inköp of unit drinks updates fridge availability immediately", async () => {
  const beer = await register();
  expect(await fridgeDrink(beer.id)).toMatchObject({ availability: "Sold out" });

  const saved = await request("/stock-purchases", "POST", {
    effectiveAt: minutesAgo(1),
    lines: [{ productId: beer.id, quantity: 2, netAmountMinor: 2000 }],
  });
  expect(saved.status).toBe(201);
  expect(await fridgeDrink(beer.id)).toMatchObject({ availability: "Low stock" });

  expect(
    (
      await request("/stock-purchases", "POST", {
        effectiveAt: minutesAgo(0),
        lines: [{ productId: beer.id, quantity: 1, unitsPerPack: 6, netAmountMinor: 6000 }],
      })
    ).status,
  ).toBe(201);
  expect(await fridgeDrink(beer.id)).toMatchObject({ availability: "In stock" });
});

test("an effective time over 5 minutes ahead is rejected and a smaller lead is clamped to the recorded time", async () => {
  const beer = await register();
  const line = { productId: beer.id, quantity: 4, netAmountMinor: 4000 };
  const future = await request("/stock-purchases", "POST", { effectiveAt: minutesAgo(-6), lines: [line] });
  expect(future.status).toBe(400);
  expect(await future.json()).toMatchObject({ code: "FUTURE_EFFECTIVE_TIME" });
  expect(await fridgeDrink(beer.id)).toMatchObject({ availability: "Sold out" });

  const ahead = await request("/stock-purchases", "POST", { effectiveAt: minutesAgo(-4), lines: [line] });
  expect(ahead.status).toBe(201);
  const saved = (await ahead.json()) as StockPurchase;
  expect(saved.effectiveAt).toBe(saved.recordedAt);
  expect(Date.parse(saved.recordedAt)).toBeLessThan(Date.now() + 60_000);
  expect(await fridgeDrink(beer.id)).toMatchObject({ availability: "In stock" });
});

test("replaying an Idempotency-Key returns the original Inköp and posts nothing new", async () => {
  const beer = await register();
  const receipt = { effectiveAt: minutesAgo(1), lines: [{ productId: beer.id, quantity: 3, netAmountMinor: 3000 }] };
  const key = crypto.randomUUID();
  const retries = await Promise.all([request("/stock-purchases", "POST", receipt, key), request("/stock-purchases", "POST", receipt, key)]);
  expect(retries.map(({ status }) => status)).toEqual([201, 201]);
  const [original, replay] = await Promise.all(retries.map((response) => response.json() as Promise<StockPurchase>));
  expect(replay).toEqual(original!);
  expect((await request("/stock-purchases", "POST", receipt, key)).status).toBe(201);
  expect(await fridgeDrink(beer.id)).toMatchObject({ availability: "Low stock" });
  const listed = (await (await request("/stock-purchases")).json()) as StockPurchaseSummary[];
  expect(listed.filter(({ id }) => id === original!.id)).toHaveLength(1);

  const conflict = await request("/stock-purchases", "POST", { ...receipt, note: "Different receipt" }, key);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ code: "OPERATION_KEY_CONFLICT" });
  expect(await fridgeDrink(beer.id)).toMatchObject({ availability: "Low stock" });
});

test("keeps the receipt with packs, pant and notes, and saves the entered unit price as Förvalt inköpspris", async () => {
  const can = await register("can");
  const bottle = await register("bottle");
  const receipt = {
    effectiveAt: minutesAgo(5),
    lines: [
      { productId: can.id, quantity: 2, unitsPerPack: 6, netAmountMinor: 12000, purchasePriceMinor: 1000, note: "Discount applied" },
      { productId: can.id, quantity: 3, netAmountMinor: 3600, pantPerCanMinor: 100 },
      { productId: bottle.id, quantity: 4, netAmountMinor: 4000 },
    ],
    receiptTotalMinor: 21400,
    returnedPantMinor: 500,
    note: "Includes snacks",
  };
  const response = await request("/stock-purchases", "POST", receipt);
  expect(response.status).toBe(201);
  const saved = (await response.json()) as StockPurchase;
  expect(saved).toMatchObject({
    status: "saved",
    receiptTotalMinor: 21400,
    pantMinor: null,
    returnedPantMinor: 500,
    note: "Includes snacks",
    lines: [
      { productId: can.id, quantity: 2, unitsPerPack: 6, netAmountMinor: 12000, pantMinor: 2400, note: "Discount applied" },
      { productId: can.id, quantity: 3, unitsPerPack: null, netAmountMinor: 3600, pantMinor: 300, note: null },
      { productId: bottle.id, quantity: 4, unitsPerPack: null, netAmountMinor: 4000, pantMinor: null, note: null },
    ],
    movements: [
      { productId: can.id, quantity: 12, unitCostMinor: 1000, balanceAfter: 12 },
      { productId: can.id, quantity: 3, unitCostMinor: 1200, balanceAfter: 15, averageCostAfterMinor: 1040 },
      { productId: bottle.id, quantity: 4, unitCostMinor: 1000, balanceAfter: 4 },
    ],
  });
  expect(await (await request(`/stock-purchases/${saved.id}`)).json()).toEqual(saved);
  const listed = await (await request("/products?q=" + encodeURIComponent(can.name))).json();
  expect(listed).toMatchObject({ products: [{ id: can.id, purchasePriceMinor: 1000 }] });
});

test("rejects lines an Inköp can't record", async () => {
  const beer = await register();
  const bottle = await register("bottle");
  const gin = await request("/products", "POST", {
    name: "Stock purchase gin " + crypto.randomUUID(),
    kind: "liquor",
    barcodes: [],
    purchasePriceMinor: 1000,
  });
  const { id: ginId } = (await gin.json()) as { id: string };
  const save = (lines: object[], effectiveAt = minutesAgo(10)) => request("/stock-purchases", "POST", { effectiveAt, lines });
  const line = { productId: beer.id, quantity: 3, netAmountMinor: 3000 };

  for (const lines of [
    [{ ...line, productId: ginId }],
    [{ ...line, productId: bottle.id, pantPerCanMinor: 100 }],
    [{ ...line, purchasePriceMinor: 900 }],
    [{ ...line, productId: crypto.randomUUID() }],
    [],
  ]) {
    const rejected = await save(lines);
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({ code: "INVALID_INPUT" });
  }
  expect((await request(`/stock-purchases/${crypto.randomUUID()}`)).status).toBe(404);
  expect(await fridgeDrink(beer.id)).toMatchObject({ availability: "Sold out" });
});

test("purchase cost is the moving average of what was paid, excluding pant", async () => {
  const beer = await register();
  const first = await request("/stock-purchases", "POST", {
    effectiveAt: minutesAgo(2),
    lines: [{ productId: beer.id, quantity: 10, netAmountMinor: 8000, pantPerCanMinor: 100 }],
  });
  expect(first.status).toBe(201);
  expect((await first.json()) as StockPurchase).toMatchObject({
    movements: [{ productId: beer.id, quantity: 10, unitCostMinor: 800, balanceBefore: 0, balanceAfter: 10, averageCostAfterMinor: 800 }],
  });

  const second = await request("/stock-purchases", "POST", {
    effectiveAt: minutesAgo(1),
    lines: [{ productId: beer.id, quantity: 2, unitsPerPack: 10, netAmountMinor: 22000 }],
  });
  expect(second.status).toBe(201);
  expect((await second.json()) as StockPurchase).toMatchObject({
    movements: [{ quantity: 20, unitCostMinor: 1100, balanceBefore: 10, balanceAfter: 30, averageCostAfterMinor: 1000 }],
  });
});

test("an Inköp takes an existing supplier or adds one inline, and supplier names are unique ignoring case", async () => {
  const beer = await register();
  const name = "Supplier " + crypto.randomUUID();
  const lines = [{ productId: beer.id, quantity: 1, netAmountMinor: 1000 }];
  const save = (supplier?: unknown) => request("/stock-purchases", "POST", { effectiveAt: minutesAgo(0), lines, supplier });

  const none = await save();
  expect(none.status).toBe(201);
  expect(((await none.json()) as StockPurchase).supplier).toBeNull();

  const added = await save({ name });
  expect(added.status).toBe(201);
  const { supplier, id } = (await added.json()) as StockPurchase;
  expect(supplier).toEqual({ id: expect.any(String), name });

  const sameName = (await (await save({ name: name.toUpperCase() })).json()) as StockPurchase;
  expect(sameName.supplier).toEqual(supplier);
  const byId = (await (await save({ id: supplier!.id })).json()) as StockPurchase;
  expect(byId.supplier).toEqual(supplier);

  const suppliers = (await (await request("/suppliers")).json()) as { id: string; name: string }[];
  expect(suppliers.filter((entry) => entry.name.toLowerCase() === name.toLowerCase())).toEqual([supplier!]);

  const detail = (await (await request(`/stock-purchases/${id}`)).json()) as StockPurchase;
  expect(detail.supplier).toEqual(supplier);
  const listed = ((await (await request("/stock-purchases")).json()) as StockPurchaseSummary[]).find((entry) => entry.id === id);
  expect(listed?.supplier).toEqual(supplier);

  expect((await save({ id: crypto.randomUUID() })).status).toBe(404);
  for (const invalid of [{ name: "  " }, { name: "x".repeat(81) }, { id: supplier!.id, name }, "Coop"]) {
    expect((await save(invalid)).status).toBe(400);
  }
  const member = await memberTestApp(client).signIn();
  expect((await member.request("/suppliers")).status).toBe(403);
});

test("purchase details keep one snapshot when the purchase is voided between detail queries", async () => {
  const beer = await register();
  const response = await request("/stock-purchases", "POST", {
    effectiveAt: minutesAgo(1),
    lines: [{ productId: beer.id, quantity: 3, netAmountMinor: 3000 }],
  });
  expect(response.status).toBe(201);
  const saved = (await response.json()) as StockPurchase;
  let reading: Promise<Response> | undefined;
  await client.begin(async (lock) => {
    // The header is read first. Pause the detail request on the separate receipt-line read.
    await lock`lock table klokkylen.purchase_receipt_lines in access exclusive mode`;
    reading = Promise.resolve(request(`/stock-purchases/${saved.id}`));
    let waiting = false;
    for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
      const [activity] = await client`
        select exists (select 1 from pg_stat_activity where datname = current_database()
          and wait_event_type = 'Lock' and query like '%purchase_receipt_lines%') as waiting
      `;
      waiting = activity!.waiting;
      if (!waiting) await Bun.sleep(10);
    }
    expect(waiting).toBe(true);
    expect((await request(`/records/${saved.id}/void`, "POST", { reason: "Wrong receipt" })).status).toBe(200);
  });
  const before = await reading!;
  expect(before.status).toBe(200);
  expect(await before.json()).toMatchObject({ status: "saved", movements: [{ quantity: 3, balanceAfter: 3 }] });
  const after = await request(`/stock-purchases/${saved.id}`);
  expect(await after.json()).toMatchObject({ status: "void", movements: [] });
});

test("receipt uploads verify bytes, isolate PUT replays, order versions and retry cleanup", async () => {
  const beer = await register();
  const purchase = await request("/stock-purchases", "POST", {
    effectiveAt: minutesAgo(1),
    lines: [{ productId: beer.id, quantity: 1, netAmountMinor: 1000 }],
  });
  const { id } = (await purchase.json()) as StockPurchase;
  const [account] =
    await client`insert into klokkylen.accounts(issuer,subject) values ('receipt-test',${crypto.randomUUID()}) returning id`;
  const objects = new Map<string, Blob>();
  let rejectDeletes = true;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const { pathname: key, searchParams } = new URL(req.url);
      if (searchParams.has("list-type")) {
        // One object a page, so that listing has to follow the pages.
        const keys = [...objects.keys()].map((path) => path.slice("/klokkylen/".length));
        const matching = keys.filter((name) => name.startsWith(searchParams.get("prefix") ?? ""));
        const page = Number(searchParams.get("continuation-token") ?? 0);
        const more = page + 1 < matching.length;
        return new Response(
          `<ListBucketResult><Name>klokkylen</Name><IsTruncated>${more}</IsTruncated>` +
            (more ? `<NextContinuationToken>${page + 1}</NextContinuationToken>` : "") +
            (matching[page] ? `<Contents><Key>${matching[page]}</Key><Size>1</Size></Contents>` : "") +
            "</ListBucketResult>",
          { headers: { "Content-Type": "application/xml" } },
        );
      }
      if (req.method === "PUT") {
        objects.set(key, new Blob([await req.arrayBuffer()], { type: req.headers.get("content-type")! }));
        return new Response(null);
      }
      if (req.method === "DELETE") {
        if (rejectDeletes) return new Response(null, { status: 403 });
        objects.delete(key);
        return new Response(null, { status: 204 });
      }
      const data = objects.get(key);
      return data ? new Response(data) : new Response(null, { status: 404 });
    },
  });
  try {
    const real = process.env.TEST_RECEIPT_GARAGE === "1";
    if (real) {
      expect(process.env.S3_BUCKET).toMatch(/^fixture-[a-f0-9]{16}$/);
      expect(process.env.S3_ENDPOINT).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    }
    const settings = real
      ? {
          S3_ENDPOINT: process.env.S3_ENDPOINT,
          S3_REGION: process.env.S3_REGION,
          S3_BUCKET: process.env.S3_BUCKET,
          S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
          S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
        }
      : {
          S3_ENDPOINT: server.url.origin,
          S3_REGION: "garage",
          S3_BUCKET: "klokkylen",
          S3_ACCESS_KEY_ID: "test",
          S3_SECRET_ACCESS_KEY: "test",
        };
    const storage = receiptStorage(settings)!;
    async function checkStorage() {
      const cli = Bun.spawn([process.execPath, "cli.ts", "storage", "check"], {
        cwd: resolve(import.meta.dir, "../.."),
        env: { PATH: process.env.PATH, DATABASE_URL: process.env.TEST_DATABASE_URL, ...settings },
      });
      return { output: await new Response(cli.stdout).text(), code: await cli.exited };
    }
    const api = createApp(client, {
      receiptStorage: storage,
      resolveViewer: async () => ({ accountId: account!.id, name: "Test", adminAccess: async () => "granted" }),
    });
    const path = "/api/stock-purchases/" + id + "/images";
    const post = (body: unknown, suffix = "") => api.request(path + suffix, { method: "POST", body: JSON.stringify(body) });
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
    const upload = (size: number, contentType = "image/png", replaces?: string) => post({ contentType, size, replaces }, "/upload");
    expect((await upload(150001)).status).toBe(400);
    expect((await upload(100, "image/svg+xml")).status).toBe(400);
    async function add(replaces?: string) {
      const response = await upload(png.length, "image/png", replaces);
      expect(response.status).toBe(201);
      const ticket = (await response.json()) as { url: string; id: string };
      expect(ticket.url).toBe(path + "/" + ticket.id);
      const put = (body: Buffer) =>
        api.request(ticket.url, { method: "PUT", body: new Uint8Array(body), headers: { "Content-Type": "image/png" } });
      const finish = () => post({ action: "finish", id: ticket.id });
      expect((await put(Buffer.alloc(150001))).status).toBe(400);
      await put(Buffer.alloc(png.length));
      expect((await finish()).status).toBe(400);
      await put(png);
      // A lost response may cause a second finish while the first one holds the purchase lock.
      expect((await Promise.all([finish(), finish()])).map((reply) => reply.status)).toEqual([200, 200]);
      expect((await put(png)).status).toBe(404);
      expect((await finish()).status).toBe(200);
      return ticket.id;
    }
    const first = await add();
    const second = await add();
    await post({ id: second, action: "up" });
    const replacement = await add(second);
    const rows = (await (await api.request(path)).json()) as { id: string }[];
    expect(rows.map((row) => row.id)).toEqual([replacement, first]);
    expect((await api.request(path + "/" + second)).status).toBe(404);
    const download = await api.request(path + "/" + replacement);
    expect(download.headers.get("cache-control")).toBe("private, no-store");
    expect(download.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await download.bytes())).toEqual(png);
    const before = [...objects.keys()];
    const complete = await checkStorage();
    expect(complete.output).toContain("Receipt images: 2. Missing from storage: 0.");
    expect(complete.code).toBe(0);
    expect([...objects.keys()]).toEqual(before);
    const lostKey = "/klokkylen/" + (await client`select object_key from klokkylen.receipt_images where id=${replacement}`)[0]!.object_key;
    if (real) {
      const competing = await Promise.all(
        [0, 1].map(async () => {
          const reserved = await upload(png.length, "image/png", first);
          const ticket = (await reserved.json()) as { id: string; url: string };
          const put = await api.request(ticket.url, { method: "PUT", headers: { "Content-Type": "image/png" }, body: png });
          expect(put.status).toBe(204);
          return ticket.id;
        }),
      );
      const results = await Promise.all(competing.map((id) => post({ id, action: "finish" })));
      expect(results.map((result) => result.status).sort()).toEqual([200, 404]);
      const winner = competing[results.findIndex((result) => result.status === 200)]!;
      expect((await api.request(path + "/" + winner)).status).toBe(200);
      expect((await api.request(path + "/" + first)).status).toBe(404);
      await post({ action: "remove", id: winner });
      await client`update klokkylen.receipt_images set created_at=now()-interval '1 hour', retired_at=now()-interval '91 days' where purchase_id=${id}`;
      await cleanReceipts(drizzle({ client }), storage);
      expect((await storage.list("receipts/")).keys).toEqual([lostKey.slice("/klokkylen/".length)]);
      return;
    }
    const lost = objects.get(lostKey)!;
    objects.delete(lostKey);
    const incomplete = await checkStorage();
    expect(incomplete.output).toContain("Receipt images: 2. Missing from storage: 1.");
    expect(incomplete.output).toContain(`purchase ${id}: ${lostKey.slice("/klokkylen/".length)}`);
    expect(incomplete.code).toBe(1);
    objects.set(lostKey, lost);

    await post({ action: "remove", id: first });
    const db = drizzle({ client: client });
    await cleanReceipts(db, storage);
    expect(objects.size).toBe(6);
    await client`update klokkylen.receipt_images set created_at=now()-interval '1 hour' where purchase_id=${id}`;
    await cleanReceipts(db, storage);
    expect(objects.size).toBe(6);
    rejectDeletes = false;
    const abandoned = (await (await upload(123)).json()) as { url: string };
    await api.request(abandoned.url, { method: "PUT", body: new Uint8Array(123), headers: { "Content-Type": "image/png" } });
    await client`update klokkylen.receipt_images set created_at=now()-interval '1 hour' where purchase_id=${id}`;
    await cleanReceipts(db, storage);
    await client`update klokkylen.receipt_images set retired_at=now()-interval '91 days' where position is null`;
    await cleanReceipts(db, storage);
    expect([...objects.keys()]).toEqual([lostKey]);
    const [audit] = await client`select * from klokkylen.receipt_images where id=${replacement}`;
    expect(audit).toMatchObject({ replaces: second, uploaded_by: account!.id, uploaded_at: expect.any(Date) });
    await client`delete from klokkylen.purchase_receipts where record_id=${id}`;
    await cleanReceipts(db, storage);
    await client`update klokkylen.receipt_images set retired_at=now()-interval '91 days' where id=${replacement}`;
    await cleanReceipts(db, storage);
    expect(objects.size).toBe(0);
    await client`insert into klokkylen.purchase_receipts(record_id) values (${id})`;
  } finally {
    await server.stop(true);
  }
});
