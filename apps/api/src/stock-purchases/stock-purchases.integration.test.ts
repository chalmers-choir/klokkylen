import { afterAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import type { FridgeDrink } from "@klokkylen/contracts/catalogue";
import type { StockPurchase, StockPurchaseSummary } from "@klokkylen/contracts/stock-purchases";
import { drizzle } from "drizzle-orm/postgres-js";
import { createApp } from "../app";
import { memberTestApp } from "../auth/member-test-app";
import { signedInAsAdmin } from "../auth/test-access";
import { testDatabase } from "../db/test-database";
import { receiptStorage } from "../storage";
import { receiptFiles } from "./receipt-storage";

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

test("receipt uploads verify one private copy, keep order and retire replaced evidence", async () => {
  const beer = await register();
  const purchase = await request("/stock-purchases", "POST", {
    effectiveAt: minutesAgo(1),
    lines: [{ productId: beer.id, quantity: 1, netAmountMinor: 1000 }],
  });
  const { id } = (await purchase.json()) as StockPurchase;
  const [account] =
    await client`insert into klokkylen.accounts(issuer,subject) values ('receipt-test',${crypto.randomUUID()}) returning id`;
  const objects = new Map<string, Blob>();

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
        objects.delete(key);
        return new Response(null, { status: 204 });
      }
      const data = objects.get(key);
      return data
        ? new Response(req.method === "HEAD" ? null : data, { headers: { "Content-Length": String(data.size), "Content-Type": data.type } })
        : new Response(null, { status: 404 });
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
    const db = drizzle({ client });
    const files = receiptFiles(db, storage);
    const api = createApp(client, {
      receiptStorage: files,
      resolveViewer: async () => ({ accountId: account!.id, name: "Test", adminAccess: async () => "granted" }),
    });
    const path = "/api/stock-purchases/" + id + "/images";
    const post = (body: unknown) => api.request(path, { method: "POST", body: JSON.stringify(body) });
    const png = new Uint8Array(
      Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"),
    );
    const put = (imageId: string, bytes: Uint8Array = png, replaces?: string, type = "image/png") =>
      api.request(path + "/" + imageId + (replaces ? "?replaces=" + replaces : ""), {
        method: "PUT",
        body: new Uint8Array(bytes),
        headers: { "content-type": type },
      });
    expect((await put(crypto.randomUUID(), new Uint8Array(150001))).status).toBe(400);
    expect((await put(crypto.randomUUID(), png, undefined, "image/svg+xml")).status).toBe(400);
    expect((await put(crypto.randomUUID(), png, undefined, "image/jpeg")).status).toBe(400);
    expect((await put(crypto.randomUUID(), new Uint8Array(10))).status).toBe(400);
    async function add(replaces?: string) {
      const imageId = crypto.randomUUID();
      expect((await put(imageId, png, replaces)).status).toBe(204);
      expect((await put(imageId, png, replaces)).status).toBe(204);
      return imageId;
    }
    const first = await add();
    const second = await add();
    expect((await put(first, png, second)).status).toBe(409);
    await post({ id: second, action: "up" });
    const replacement = await add(second);
    const rows = (await (await api.request(path)).json()) as { id: string }[];
    expect(rows.map((row) => row.id)).toEqual([replacement, first]);
    expect((await api.request(path + "/" + second)).status).toBe(404);
    const download = await api.request(path + "/" + replacement);
    expect(download.headers.get("cache-control")).toBe("private, no-store");
    expect(download.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await download.bytes())).toEqual(png);
    const before = [...objects.keys()];
    const complete = await checkStorage();
    expect(complete.output).toContain("Receipt images: 2. Missing from storage: 0.");
    expect(complete.code).toBe(0);
    expect([...objects.keys()]).toEqual(before);
    expect(real ? (await storage.list("files/")).keys.length : objects.size).toBe(3);
    expect((await storage.list("pending/")).keys).toHaveLength(0);
    const [audit] = await client`select * from klokkylen.receipt_images where id=${replacement}`;
    expect(audit).toMatchObject({ replaces: second, uploaded_by: account!.id, uploaded_at: expect.any(Date) });
    const lostKey = "files/" + audit!.file_id;
    const competing = await Promise.all([put(crypto.randomUUID(), png, first), put(crypto.randomUUID(), png, first)]);
    expect(competing.map((r) => r.status).sort()).toEqual([204, 404]);
    await storage.delete(lostKey);
    await expect(files.check()).rejects.toBeDefined();
    const incomplete = await checkStorage();
    expect(incomplete.output).toContain("Receipt images: 2. Missing from storage: 1.");
    expect(incomplete.code).toBe(1);
    await storage.write(lostKey, png, "image/png");
    expect((await post({ id: replacement, action: "remove" })).status).toBe(200);
    await files.cleanup();
    expect(await storage.read(lostKey)).toEqual(new Uint8Array(png));
    const retained = await client`select * from storage_file where delete_after > now()+interval '89 days' and retry_after is null`;
    expect(retained.length).toBe(3);
    const legacyId = crypto.randomUUID();
    const legacyKey = "receipts/" + legacyId;
    await storage.write(legacyKey, png, "image/png");
    await client`insert into klokkylen.receipt_images(id,purchase_id,object_key,content_type,size,position,uploaded_by,uploaded_at,staging_deleted)
      values(${legacyId},${id},${legacyKey},'image/png',${png.length},3,${account!.id},now(),true)`;
    expect(new Uint8Array(await (await api.request(path + "/" + legacyId)).bytes())).toEqual(png);
    expect((await checkStorage()).code).toBe(0);
    expect((await post({ id: legacyId, action: "remove" })).status).toBe(200);
    await files.cleanup();
    expect((await storage.list("receipts/")).keys).toContain(legacyKey);
    const abandoned = crypto.randomUUID();
    await client`insert into klokkylen.receipt_images(id,purchase_id,object_key,content_type,size,uploaded_by,created_at)
      values(${abandoned},${id},${"receipts/" + abandoned},'image/png',${png.length},${account!.id},now()-interval '1 hour')`;
    await storage.write("pending/" + abandoned, png, "image/png");
    await files.cleanup();
    expect((await storage.list("pending/")).keys).toEqual([]);
    await client`delete from klokkylen.purchase_receipts where record_id=${id}`;
    await files.cleanup();
    await client`update klokkylen.receipt_images set created_at=now()-interval '92 days',retired_at=now()-interval '91 days' where id=${legacyId}`;
    await client`update storage_file set delete_after=now()-interval '1 day' where delete_after is not null`;
    await files.cleanup();
    expect((await storage.list("files/")).keys).toEqual([]);
    expect((await storage.list("receipts/")).keys).toEqual([]);
    await client`insert into klokkylen.purchase_receipts(record_id) values (${id})`;
  } finally {
    await server.stop(true);
  }
});
