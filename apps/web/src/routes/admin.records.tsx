import { createFileRoute } from "@tanstack/react-router";
import { productsQuery } from "~/catalogue/api";
import { recordsQuery } from "~/records/api";
import { RecordsPage } from "~/records/records-page";
import { filtersOf, readStockRecordsSearch } from "~/records/search";
import { preparePageQuery } from "~/shared/page-query";

export const Route = createFileRoute("/admin/records")({
  validateSearch: readStockRecordsSearch,
  loaderDeps: ({ search }) => ({
    record: search.record,
    liquorBarcode: search.liquorBarcode,
    draft: search.draft,
    filters: filtersOf(search),
  }),
  loader: async ({ cause, context: { queryClient, session }, deps: { liquorBarcode, draft, filters } }) => {
    if (!session?.admin || cause === "stay") return;
    await Promise.all([
      // The page shows its own error and retry control if the first page fails.
      queryClient.ensureInfiniteQueryData({ ...recordsQuery(filters), revalidateIfStale: true }).catch(() => undefined),
      liquorBarcode || draft ? preparePageQuery(queryClient, productsQuery) : undefined,
    ]);
  },
  component: RecordsPage,
});
