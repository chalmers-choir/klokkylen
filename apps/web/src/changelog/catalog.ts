import { queryOptions, useQuery } from "@tanstack/react-query";
import { getHealth } from "~/api/generated";
import { selectReleases } from "./releases";

// Embedded by vite.config.ts.
declare const KLOKKYLEN_RELEASES: unknown[];
declare const KLOKKYLEN_VERSION: string;

const environmentQuery = queryOptions({
  queryKey: ["environment"],
  queryFn: async ({ signal }) => {
    const { data } = await getHealth({ signal });
    if (!data) throw new Error("Klokkylen is unavailable");
    return data.environment ?? "production";
  },
  staleTime: Infinity,
});

export function useReleases() {
  // Betas stay hidden until the API says this deployment may show them.
  const { data: environment = "production" } = useQuery(environmentQuery);
  return selectReleases(KLOKKYLEN_RELEASES, { version: KLOKKYLEN_VERSION, environment });
}
