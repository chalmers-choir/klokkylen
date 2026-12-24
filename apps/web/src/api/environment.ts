import { queryOptions, useQuery } from "@tanstack/react-query";
import { getHealth, type GetHealthResponse } from "./generated";

export type Environment = GetHealthResponse["environment"];

const environmentQuery = queryOptions({
  queryKey: ["environment"],
  queryFn: async ({ signal }) => {
    const { data } = await getHealth({ signal });
    if (!data) throw new Error("Klokkylen is unavailable");
    return data.environment ?? "production";
  },
  staleTime: Infinity,
});

/** Where the API runs, or undefined until it has answered. */
export function useEnvironment(): Environment {
  return useQuery(environmentQuery).data;
}
