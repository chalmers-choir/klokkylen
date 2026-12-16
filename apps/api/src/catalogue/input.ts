import { defaultPourMl, productTagKey } from "@klokkylen/contracts/catalogue";
import { productBodySchema, productImageSchema, productUrlSchema } from "@klokkylen/contracts/catalogue-wire";
import * as v from "valibot";
import { RequestError, readInput } from "../http-input";

export function readProduct(
  input: Omit<v.InferOutput<typeof productBodySchema>, "initialPrice" | "confirmDuplicateName">,
  existing?: { imageUrl: string | null; defaultPurchasePriceMinor: number | null },
) {
  const { tags, kind, imageUrl, productUrl, purchasePriceMinor, container, shelf, pourMl, ...product } = input;
  if (purchasePriceMinor === undefined && existing?.defaultPurchasePriceMinor == null) {
    throw new RequestError("Ange inköpspris i SEK.");
  }

  const names = new Map<string, string>();
  for (const name of tags ?? []) {
    const key = productTagKey(name);
    if (!names.has(key)) names.set(key, name);
  }
  const tagEntries =
    tags === undefined ? undefined : [...names].sort(([left], [right]) => (left < right ? -1 : 1)).map(([key, name]) => ({ key, name }));

  return {
    ...product,
    kind,
    container: kind === "unit" ? (container ?? null) : null,
    shelf: shelf ?? null,
    imageUrl:
      imageUrl === existing?.imageUrl || imageUrl === undefined
        ? undefined
        : imageUrl === null
          ? null
          : readInput(productImageSchema, imageUrl),
    productUrl: productUrl == null ? productUrl : readInput(productUrlSchema, productUrl),
    defaultPurchasePriceMinor: purchasePriceMinor,
    pourMl: kind === "liquor" ? (pourMl ?? defaultPourMl) : null,
    tagEntries,
  };
}
