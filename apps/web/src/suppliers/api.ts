import { queryOptions } from "@tanstack/react-query";
import { listSuppliers } from "~/api/generated";
import { apiRequest } from "~/api/request";

export const suppliersQuery = queryOptions({
  queryKey: ["suppliers"],
  queryFn: ({ signal }) =>
    apiRequest((options) => listSuppliers(options), "Det gick inte att läsa in leverantörerna. Försök igen.", signal),
  staleTime: 30_000,
});
