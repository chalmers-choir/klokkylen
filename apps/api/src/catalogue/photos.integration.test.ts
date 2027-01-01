import { afterAll, expect, test } from "bun:test";
import { memoryStorage } from "@chalmers-choir/storage";
import { drizzle } from "drizzle-orm/postgres-js";
import { createApp } from "../app";
import { testDatabase } from "../db/test-database";
import { photoMaintenance } from "./photos";

const client = testDatabase();
afterAll(async () => client.end());
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const photo = "data:image/png;base64," + png;

test("only a visible product's current verified photo is readable, even through failed replacement and cleanup retries", async () => {
  const objects = memoryStorage();
  const maintenance = photoMaintenance(drizzle({ client }), objects);
  const [account] = await client`insert into klokkylen.accounts(issuer,subject) values ('photos',${crypto.randomUUID()}) returning id`;
  const app = (admin: boolean) =>
    createApp(client, { productStorage: objects, resolveViewer: async () => ({ admin, accountId: account!.id, name: null }) });
  const admin = app(true),
    member = app(false);
  const name = crypto.randomUUID();
  const body = {
    name,
    kind: "unit",
    container: "can",
    shelf: "beer",
    purchasePriceMinor: 500,
    barcodes: [],
    initialPrice: { amountMinor: 1000, effectiveDate: "2026-01-01" },
  };
  const created = await admin.request("/api/products", { method: "POST", body: JSON.stringify({ ...body, photo }) });
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const path = "/api/products/" + id;
  const update = (data: object) => admin.request(path, { method: "PUT", body: JSON.stringify({ ...body, ...data }) });
  const current = async () => (await (await admin.request("/api/products?q=" + name)).json()).products[0].imageUrl;
  const first = await current();
  expect(first).toStartWith("/api/products/fridge/" + id + "/image/");
  const [row] = await client`select * from klokkylen.product_images where product_id=${id}`;
  expect(row).toMatchObject({
    object_key: "products/" + row!.id,
    uploaded_by: account!.id,
    content_type: "image/png",
    size: Buffer.from(png, "base64").length,
    delete_after: null,
  });
  const download = await member.request(first);
  expect(download.headers.get("cache-control")).toBe("private, no-cache, must-revalidate");
  expect(download.headers.get("vary")).toBe("Cookie");
  const etag = download.headers.get("etag")!;
  expect(etag).toBe('"' + row!.id + '"');
  expect(Buffer.from(await download.bytes()).toString("base64")).toBe(png);
  const conditional = { headers: { "If-None-Match": etag } };
  const readBytes = objects.read;
  objects.read = async () => {
    throw Error("A cache hit must not read Garage");
  };
  for (const value of [etag, "W/" + etag, '"other", ' + etag, "*"]) {
    const revalidated = await member.request(first, { headers: { "If-None-Match": value } });
    expect(revalidated.status).toBe(304);
    expect(revalidated.headers.get("etag")).toBe(etag);
    expect(revalidated.headers.get("cache-control")).toBe("private, no-cache, must-revalidate");
    expect(await revalidated.text()).toBe("");
  }
  expect((await createApp(client, { productStorage: objects, resolveViewer: async () => null }).request(first, conditional)).status).toBe(
    401,
  );
  objects.read = readBytes;
  expect((await member.request(first, { headers: { "If-None-Match": '"different"' } })).status).toBe(200);
  expect((await member.request(path, { method: "PUT", body: JSON.stringify({ ...body, photo }) })).status).toBe(403);
  expect((await createApp(client, { resolveViewer: async () => null }).request(first)).status).toBe(401);
  const receipt = crypto.randomUUID();
  await objects.write("files/" + receipt, new Uint8Array([42]), "image/png");
  expect((await member.request(first.replace(row!.id, receipt))).status).toBe(404);
  expect((await member.request("/api/stock-purchases/" + id + "/images/" + receipt)).status).toBe(403);
  const read = objects.read;
  objects.read = async () => new Uint8Array([42]);
  expect((await update({ photo })).status).toBe(500);
  objects.read = read;
  expect(await current()).toBe(first);
  const wide = await new Bun.Image(new Uint8Array(Buffer.from(png, "base64"))).resize(1025, 10, { fit: "fill" }).png().bytes();
  for (const bad of [
    photo.replace("png", "jpeg"),
    "data:image/png;base64,AAAA",
    "data:image/png;base64," + Buffer.from(wide).toString("base64"),
    "data:image/png;base64," + "A".repeat(333336),
  ]) {
    expect((await update({ photo: bad })).status).toBe(400);
  }
  expect((await update({ photo, previousImageUrl: null })).status).toBe(409);
  expect(await current()).toBe(first);
  expect((await update({ photo, previousImageUrl: first })).status).toBe(200);
  const second = await current();
  // A unique barcode conflict occurs after the replacement is staged inside the transaction.
  const barcode = crypto.randomUUID();
  const other = await admin.request("/api/products", {
    method: "POST",
    body: JSON.stringify({ ...body, name: crypto.randomUUID(), barcodes: [barcode] }),
  });
  expect(other.status).toBe(201);
  expect((await update({ photo, barcodes: [barcode] })).status).toBe(409);
  expect(await current()).toBe(second);
  expect(second).not.toBe(first);
  expect((await member.request(first, conditional)).status).toBe(404);
  const replacement = await member.request(second, conditional);
  expect(replacement.status).toBe(200);
  const secondEtag = replacement.headers.get("etag")!;
  expect(secondEtag).not.toBe(etag);
  expect((await member.request(second)).status).toBe(200);
  await admin.request(path + "/status", { method: "PATCH", body: JSON.stringify({ active: false }) });
  expect((await member.request(second, { headers: { "If-None-Match": secondEtag } })).status).toBe(404);
  expect((await admin.request(second, { headers: { "If-None-Match": secondEtag } })).status).toBe(304);
  const link = "https://images.openfoodfacts.org/images/products/123/photo.jpg";
  expect((await update({ imageUrl: link })).status).toBe(400);
  expect(await current()).toBe(second);
  expect((await update({ imageUrl: null })).status).toBe(200);
  expect((await admin.request(second)).status).toBe(404);
  expect((await update({ photo })).status).toBe(200);
  expect((await update({ imageUrl: null })).status).toBe(200);
  expect(await current()).toBeNull();
  expect((await update({ photo })).status).toBe(200);
  const last = await current();
  const expire = () =>
    client`update klokkylen.product_images set delete_after=now()-interval '1 day' where uploaded_by=${account!.id} and product_id is null`;
  expect(await maintenance.cleanup()).toEqual({ deleted: 0, failed: 0 });
  await expire();
  const remove = objects.delete;
  objects.delete = async () => {
    throw Error("unavailable");
  };
  expect((await maintenance.cleanup()).failed).toBeGreaterThan(0);
  objects.delete = remove;
  await expire();
  expect((await maintenance.cleanup()).deleted).toBeGreaterThan(0);
  expect((await objects.list("products/")).keys).toHaveLength(1);
  expect((await admin.request(last)).status).toBe(200);
  expect((await admin.request(path, { method: "DELETE" })).status).toBe(200);
  expect((await admin.request(last)).status).toBe(404);
  await expire();
  expect((await maintenance.cleanup()).deleted).toBe(1);
  expect((await objects.list("products/")).keys).toEqual([]);
  expect(await objects.read("files/" + receipt)).toEqual(new Uint8Array([42]));
});
