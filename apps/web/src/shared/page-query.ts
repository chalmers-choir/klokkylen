import { listPageSize } from "@klokkylen/contracts/http-values";
import type { EnsureQueryDataOptions, QueryClient, QueryKey } from "@tanstack/react-query";

export const pageQueryRefresh = {
  staleTime: 30_000,
  refetchInterval: 30_000,
};

export async function preparePageQuery<Data, Key extends QueryKey>(
  client: QueryClient,
  options: EnsureQueryDataOptions<Data, Error, Data, Key>,
) {
  try {
    await client.ensureQueryData({ ...options, revalidateIfStale: true });
  } catch {
    // The page handles its own query errors and retry controls.
  }
}

/** A record list's path for the page after the record `before`, or the first page. */
export function listPagePath(path: string, before: string | undefined, params = new URLSearchParams()) {
  params.set("limit", String(listPageSize));
  if (before) params.set("before", before);
  return `${path}?${params}`;
}

/** Paging for record lists: a full page may have more after it, starting after its last record. */
export const listPaging = {
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (page: readonly { id: string }[]) => (page.length === listPageSize ? page.at(-1)?.id : undefined),
};
