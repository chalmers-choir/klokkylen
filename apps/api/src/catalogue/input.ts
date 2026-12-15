import { containers, defaultPourMl, maxPourMl, maxProductDescriptionLength, maxProductImageUrlLength, maxProductTagLength, maxProductTags, maxProductUrlLength, productKinds, productTagKey, shelves } from "@klokkylen/contracts/catalogue";
import { maxPriceMinor } from "@klokkylen/contracts/price-wire";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import type { ProductDetails } from "@klokkylen/contracts/catalogue";

import { RequestError, readText } from "../http-input";

function isOneOf<T>(values: readonly T[], value: unknown): value is T {
  return values.some((option) => option === value);
}

function readImageUrl(value: unknown) {
  if (value === undefined || value === null) return value;
  const text = readText(value, "Bildlänken", maxProductImageUrlLength);
  const url = URL.parse(text);
  if (!url || url.protocol !== "https:" || url.username || url.password) {
    throw new RequestError("Ange en direktlänk till en bild med HTTPS.");
  }
  return url.href;
}

function readProductUrl(value: unknown) {
  if (value === undefined || value === null) return value;
  const url = URL.parse(readText(value, "Produktlänken", maxProductUrlLength));
  if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new RequestError("Ange en giltig produktlänk med HTTPS eller HTTP.");
  }
  return url.href;
}

function readLevel(value: unknown) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > maxStockQuantity) {
    throw new RequestError("Ange nivåer som hela tal från 0.");
  }
  return value;
}

function readPourMl(value: unknown, kind: ProductDetails["kind"]) {
  if (kind !== "liquor") return null;
  if (value === undefined || value === null) return defaultPourMl;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > maxPourMl) {
    throw new RequestError(`Ange en shotstorlek från 1 till ${maxPourMl} ml.`);
  }
  return value;
}

function readTags(value: unknown) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > maxProductTags) {
    throw new RequestError(`Ange högst ${maxProductTags} taggar.`);
  }
  const names = new Map<string, string>();
  for (const item of value) {
    const name = readText(item, "Taggen", maxProductTagLength);
    if (/[\r\n]/.test(name)) throw new RequestError("Skriv varje tagg på en egen rad.");
    const key = productTagKey(name);
    if (!names.has(key)) names.set(key, name);
  }
  // Use the same insertion order when concurrent requests create overlapping tags.
  return [...names].sort(([left], [right]) => left < right ? -1 : 1).map(([key, name]) => ({ key, name }));
}

export function readProduct(
  input: Record<string, unknown>,
  existing?: Pick<ProductDetails, "kind" | "alcoholByVolume" | "imageUrl"> & { defaultPurchasePriceMinor: number | null },
): Omit<ProductDetails, "description" | "imageUrl" | "productUrl" | "purchasePriceMinor" | "tags"> & {
  description?: string | null;
  imageUrl?: string | null;
  productUrl?: string | null;
  defaultPurchasePriceMinor?: number | null;
  tagEntries: ReturnType<typeof readTags>;
} {
  const name = readText(input.name, "Namnet", 160);
  const { kind, container, shelf, description } = input;
  if (!isOneOf(productKinds, kind)) throw new RequestError("Välj produkttyp.");
  if (kind === "unit" && !isOneOf(containers, container)) throw new RequestError("Välj förpackning.");
  if (kind === "unit" && !isOneOf(shelves, shelf)) throw new RequestError("Välj hyllplan.");
  if (kind === "liquor" && shelf != null) throw new RequestError("Sprit har inget hyllplan.");
  const { volumeMl = null, alcoholByVolume = null, purchasePriceMinor: defaultPurchasePriceMinor } = input;
  // Every product has a purchase price, so stock found in a count is never valued at zero. Leaving it out of an
  // edit keeps the saved one.
  if (defaultPurchasePriceMinor === null || (defaultPurchasePriceMinor === undefined && existing?.defaultPurchasePriceMinor == null)) {
    throw new RequestError("Ange inköpspris i SEK.");
  }
  if (defaultPurchasePriceMinor !== undefined && (
    typeof defaultPurchasePriceMinor !== "number" || !Number.isInteger(defaultPurchasePriceMinor) ||
    defaultPurchasePriceMinor < 0 || defaultPurchasePriceMinor > maxPriceMinor
  )) {
    throw new RequestError("Ange ett giltigt inköpspris i SEK.");
  }
  const minLevel = readLevel(input.minLevel);
  const parLevel = readLevel(input.parLevel);
  if (minLevel !== null && parLevel !== null && parLevel < minLevel) {
    throw new RequestError("Påfyllningsnivån får inte vara lägre än miniminivån.");
  }
  if (kind === "liquor" && volumeMl === null) throw new RequestError("Ange flaskans volym.");
  if (volumeMl !== null && (
    typeof volumeMl !== "number" || !Number.isInteger(volumeMl) || volumeMl < 1 || volumeMl > 2147483647
  )) {
    throw new RequestError("Ange volymen i hela milliliter, minst 1.");
  }
  if (alcoholByVolume !== null && (
    typeof alcoholByVolume !== "number" || !/^\d+(\.\d{1,2})?$/.test(String(alcoholByVolume)) || alcoholByVolume > 100
  )) {
    throw new RequestError("Ange alkoholhalten från 0 till 100 % med högst två decimaler.");
  }
  if (shelf === "alcohol-free" && alcoholByVolume !== 0) {
    throw new RequestError("Hyllan Alkoholfritt kräver 0 % alkohol.");
  }
  if (!Array.isArray(input.barcodes) || input.barcodes.length > 100) {
    throw new RequestError("Ange högst 100 streckkoder.");
  }
  const barcodes = input.barcodes.map((value: unknown) => {
    const barcode = readText(value, "Streckkoden", 128);
    if (/[\r\n]/.test(barcode)) throw new RequestError("Skriv varje streckkod på en egen rad.");
    return barcode;
  });
  if (new Set(barcodes).size !== barcodes.length) {
    throw new RequestError("Ange varje streckkod bara en gång.");
  }
  const imageUrl = input.imageUrl === undefined ? existing?.imageUrl : input.imageUrl;
  const unchangedImage = existing && imageUrl === existing.imageUrl;
  return {
    name,
    description: description == null ? description : readText(description, "Beskrivningen", maxProductDescriptionLength),
    kind,
    container: kind === "unit" && isOneOf(containers, container) ? container : null,
    shelf: isOneOf(shelves, shelf) ? shelf : null,
    volumeMl,
    alcoholByVolume,
    imageUrl: unchangedImage ? undefined : readImageUrl(imageUrl),
    productUrl: readProductUrl(input.productUrl),
    defaultPurchasePriceMinor,
    minLevel,
    parLevel,
    pourMl: readPourMl(input.pourMl, kind),
    barcodes,
    tagEntries: readTags(input.tags),
  };
}
