import * as v from "valibot";
import { queryOptions } from "@tanstack/react-query";
import { supplierSchema, suppliersPath } from "@klokkylen/contracts/suppliers";
import { checkedRequest } from "~/shared/api";

const fallback = "Det gick inte att läsa in leverantörerna. Försök igen.";

export const suppliersQuery = queryOptions({
  queryKey: ["suppliers"],
  queryFn: ({ signal }) => checkedRequest(v.array(supplierSchema), suppliersPath, fallback, { signal }),
  staleTime: 30_000,
});
