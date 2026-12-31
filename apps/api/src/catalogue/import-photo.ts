import { lookup } from "node:dns/promises";
import { BlockList } from "node:net";
import {
  maxPhotoBytes,
  maxPhotoEdge,
  maxPhotoSourceBytes,
  maxPhotoSourcePixels,
  maxProductImageUrlLength,
} from "@klokkylen/contracts/catalogue";
import { RequestError } from "../http-input";

const reserved = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  reserved.addSubnet(network, prefix);

async function download(url: URL, signal: AbortSignal) {
  // Connect to the checked IPv4 address. Host keeps the original TLS and HTTP identity.
  const { address, family } = await lookup(url.hostname, { family: 4 });
  if (family !== 4 || reserved.check(address)) throw Error();
  signal.throwIfAborted();
  const target = new URL(url);
  target.hostname = address;
  return fetch(target, {
    headers: { host: url.hostname, accept: "image/webp,image/png,image/jpeg,text/html" },
    tls: { serverName: url.hostname },
    redirect: "manual",
    keepalive: false,
    proxy: "",
    signal,
  });
}

async function boundedBody(response: Response, limit: number) {
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    throw Error();
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > limit) throw Error();
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

async function previewLink(html: Uint8Array<ArrayBuffer>) {
  let link: string | undefined;
  await new HTMLRewriter()
    .on('meta[property="og:image"], meta[name="twitter:image"]', {
      element(el) {
        link ||= el.getAttribute("content")?.replaceAll("&amp;", "&");
      },
    })
    .transform(new Response(html))
    .arrayBuffer();
  if (!link) throw Error();
  return link;
}

export async function importPhoto(source: string, request = download) {
  try {
    let url = new URL(source);
    const signal = AbortSignal.timeout(10_000);
    let pageAllowed = true;
    for (let hop = 0; hop < 5; hop++) {
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        url.href.length > maxProductImageUrlLength ||
        !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(url.hostname)
      )
        throw Error();
      const response = await request(url, signal);
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        url = new URL(location, url);
        continue;
      }
      if (pageAllowed && response.headers.get("content-type")?.toLowerCase().startsWith("text/html")) {
        url = new URL(await previewLink(await boundedBody(response, 2 * 1024 * 1024)), url);
        pageAllowed = false;
        continue;
      }
      const bytes = await boundedBody(response, maxPhotoSourceBytes);
      const options = { maxPixels: maxPhotoSourcePixels };
      const { width, height, format } = await new Bun.Image(bytes, options).metadata();
      if (!["png", "jpeg", "webp"].includes(format) || width * height > maxPhotoSourcePixels) throw Error();
      for (const edge of [maxPhotoEdge, 768, 512]) {
        const scale = Math.min(1, edge / Math.max(width, height));
        const result = await new Bun.Image(bytes, options)
          .resize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
          .webp({ quality: 85 })
          .bytes();
        if (result.length <= maxPhotoBytes) return "data:image/webp;base64," + Buffer.from(result).toString("base64");
      }
      break;
    }
  } catch {
    // Do not include source URLs, addresses or provider responses in errors.
  }
  throw new RequestError("Kunde inte hämta bilden. Prova en direkt bildlänk eller välj en fil.");
}
