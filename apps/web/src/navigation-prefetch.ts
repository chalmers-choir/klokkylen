import { photoPath } from "@klokkylen/contracts/catalogue";
import type { QueryClient } from "@tanstack/react-query";
import { sameSessionScope, sessionQuery, type Session } from "~/auth/api";
import { productsQuery } from "~/catalogue/api";
import { fridgeQuery } from "~/fridge/api";
import { inventoryHistoryQuery } from "~/history/api";
import { readInventorySearch } from "~/inventory/search";
import { liquorProductsQuery } from "~/liquor/api";
import { recordsQuery } from "~/records/api";
import { pendingReportsQuery } from "~/reports/api";
import { shoppingListQuery } from "~/shopping-list/api";
import { valuationQuery } from "~/valuation/api";
import { writeOffsQuery } from "~/write-offs/api";

/** Warm each permitted tab's default view, not arbitrary filters, detail queries or further pages. */
export async function prefetchNavigation(client: QueryClient, session: Session, signal: AbortSignal) {
  if (signal.aborted || !sameSessionScope(client.getQueryData(sessionQuery.queryKey), session)) return;
  // Inactive defaults remain warm during a normal working session; their data still goes stale
  // at the ordinary page-query intervals and inventory mutations invalidate it as before.
  const gcTime = 30 * 60_000;
  const fridge = client.prefetchQuery({ ...fridgeQuery, gcTime });
  const catalogue = session.admin ? client.prefetchQuery({ ...productsQuery, gcTime }) : undefined;
  const liquor = session.admin ? client.prefetchQuery({ ...liquorProductsQuery, gcTime }) : undefined;
  const admin = session.admin
    ? [
        client.prefetchQuery({ ...shoppingListQuery, gcTime }),
        client.prefetchInfiniteQuery({ ...recordsQuery({}), pages: 1, gcTime }),
        client.prefetchInfiniteQuery({ ...writeOffsQuery("waste"), pages: 1, gcTime }),
        client.prefetchInfiniteQuery({ ...writeOffsQuery("representation"), pages: 1, gcTime }),
        client.prefetchQuery({ ...pendingReportsQuery, gcTime }),
        client.prefetchQuery({ ...inventoryHistoryQuery(readInventorySearch({}).range), gcTime }),
        client.prefetchQuery({ ...valuationQuery, gcTime }),
      ]
    : [];
  const photos = Promise.all([fridge, catalogue, liquor]).then(() => prefetchPhotos(client, session, signal));
  await Promise.all([...admin, photos]);
}

async function prefetchPhotos(client: QueryClient, session: Session, signal: AbortSignal) {
  if (signal.aborted || !sameSessionScope(client.getQueryData(sessionQuery.queryKey), session)) return;
  // Keep ahead of navigation and shelf scrolling, but never download the whole catalogue.
  // Native image loading still handles everything else. Prefetch only our own managed URLs.
  const drinks = client.getQueryData(fridgeQuery.queryKey) ?? [];
  const products = session.admin ? (client.getQueryData(productsQuery.queryKey)?.products ?? []) : [];
  const liquor = session.admin ? (client.getQueryData(liquorProductsQuery.queryKey) ?? []) : [];
  const managed = (items: readonly { imageUrl: string | null }[]) =>
    items.flatMap(({ imageUrl }) => (imageUrl?.startsWith(photoPath) ? [imageUrl] : []));
  const first = managed(drinks).slice(0, 24);
  const other = managed([...liquor, ...products])
    .filter((url) => !first.includes(url))
    .slice(0, 16);
  const urls = [...new Set([...first, ...other])];
  // Keep the first page's requests ahead of these speculative image requests.
  for (let i = 0; i < urls.length && !signal.aborted; i += 4) {
    await Promise.all(urls.slice(i, i + 4).map((url) => prefetchPhoto(url, signal)));
  }
}

function prefetchPhoto(url: string, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted || typeof Image === "undefined") return resolve();
    const image = new Image();
    const finish = () => {
      signal.removeEventListener("abort", cancel);
      image.onload = image.onerror = null;
      resolve();
    };
    const cancel = () => {
      finish();
      image.removeAttribute("src");
    };
    image.onload = image.onerror = finish;
    signal.addEventListener("abort", cancel, { once: true });
    image.fetchPriority = "low";
    image.referrerPolicy = "no-referrer";
    image.src = url;
  });
}
