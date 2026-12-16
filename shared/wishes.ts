import type { InferOutput } from "valibot";
import type { wishGroupSchema } from "./public-wire";
export const maxWishUrlLength = 4096;

export type WishGroup = InferOutput<typeof wishGroupSchema>;

export function parseSystembolagetProduct(value: unknown) {
  if (typeof value !== "string" || value.length > maxWishUrlLength) return null;
  const url = URL.parse(value.trim());
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    !["systembolaget.se", "www.systembolaget.se"].includes(url.hostname) ||
    url.port ||
    url.username ||
    url.password
  ) {
    return null;
  }
  const match = /^\/produkt\/[a-z0-9-]+\/(?:[a-z0-9-]+-)?([0-9]+)\/?$/i.exec(url.pathname);
  const productNumber = match?.[1];
  if (!productNumber) return null;
  const path = url.pathname.replace(/\/$/, "");
  return { productNumber, productUrl: `https://www.systembolaget.se${path}/` };
}
