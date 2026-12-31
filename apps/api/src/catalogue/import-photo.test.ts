import { expect, test } from "bun:test";
import { maxPhotoSourceBytes } from "@klokkylen/contracts/catalogue";
import { importPhoto } from "./import-photo";

const png = new Uint8Array(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"),
);

test("imports a product page preview, following relative links and resizing proportionally", async () => {
  const original = await new Bun.Image(png).resize(1200, 2400, { fit: "fill" }).png().bytes();
  const requests: string[] = [];
  const photo = await importPhoto("https://shop.example/drinks/one", async (url) => {
    requests.push(url.href);
    if (requests.length === 1)
      return new Response('<meta property="og:image" content="../one.png">', { headers: { "Content-Type": "text/html; charset=utf-8" } });
    return new Response(new Uint8Array(original));
  });
  expect(requests).toEqual(["https://shop.example/drinks/one", "https://shop.example/one.png"]);
  expect(photo).toStartWith("data:image/webp;base64,");
  expect(await new Bun.Image(new Uint8Array(Buffer.from(photo.split(",")[1]!, "base64"))).metadata()).toMatchObject({
    format: "webp",
    width: 512,
    height: 1024,
  });
});

test("rejects unsafe targets on every hop, oversized downloads and non-images", async () => {
  for (const location of [
    "http://shop.example/a",
    "https://user@shop.example/a",
    "https://127.0.0.1/a",
    "https://[::1]/",
    "https://shop.example:8443",
  ]) {
    let calls = 0;
    await expect(
      importPhoto("https://shop.example/a", async () => {
        calls++;
        return Response.redirect(location);
      }),
    ).rejects.toThrow("Kunde inte");
    expect(calls).toBe(1);
  }
  for (const data of [new Uint8Array(maxPhotoSourceBytes + 1), new Uint8Array([1, 2, 3])]) {
    await expect(importPhoto("https://shop.example/a", async () => new Response(data))).rejects.toThrow("Kunde inte");
  }
});
