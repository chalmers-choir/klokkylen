import type { RecordErrorCode, VoidRecordBody } from "@klokkylen/contracts/ledger";
import { infiniteQueryOptions, keepPreviousData, queryOptions } from "@tanstack/react-query";
import { getRecord, listRecordActors, listRecords, voidRecord as voidSavedRecord, type ExportRecordsData } from "~/api/generated";
import { client } from "~/api/generated/client.gen";
import { listPage, listPaging, pageQueryRefresh } from "~/api/page-query";
import { apiRequest } from "~/api/request";
import { submitInventoryOperation } from "~/inventory/operation";
import type { RecordLogFilters } from "./search";

const voidFailures = {
  fallback: "Det gick inte att makulera. Försök igen.",
  invalid: "Det gick inte att läsa makuleringen. Läs in sidan igen.",
  messages: {
    OPERATION_KEY_CONFLICT: "Försöket matchar en tidigare begäran. Läs in händelsen igen innan du försöker på nytt.",
    INVALID_INPUT: "Anledningen får vara högst 500 tecken.",
    NOT_FOUND: "Händelsen finns inte.",
    REASON_REQUIRED: "Ange en anledning till makuleringen.",
    RECORD_ALREADY_VOID: "Händelsen är redan makulerad.",
  } satisfies Partial<Record<RecordErrorCode, string>>,
};
const readFailure = "Det gick inte att läsa händelserna.";

/** Voids (Makulera) a saved record of any kind with a reason. */
export function voidRecord(id: string, body: VoidRecordBody) {
  return submitInventoryOperation(`/records/${id}/void`, body, (headers) =>
    apiRequest((options) => voidSavedRecord({ path: { id }, body, headers, ...options }), voidFailures),
  );
}

function recordFilters({ kinds, products, tags, liquor, ...filters }: RecordLogFilters) {
  return { ...filters, kind: kinds, product: products, tag: tags, liquor: liquor ? "1" : undefined } satisfies ExportRecordsData["query"];
}

export function recordsCsvUrl(filters: RecordLogFilters) {
  return client.buildUrl<ExportRecordsData>({ url: "/api/records/export.csv", query: recordFilters(filters) });
}

/** The record log, a page at a time. Each page after the first continues after the last record of the one before. */
export function recordsQuery(filters: RecordLogFilters) {
  return infiniteQueryOptions({
    ...pageQueryRefresh,
    ...listPaging,
    queryKey: ["records", filters],
    placeholderData: keepPreviousData,
    queryFn: ({ signal, pageParam }) =>
      apiRequest(
        (options) => listRecords({ query: { ...recordFilters(filters), ...listPage(pageParam) }, ...options }),
        readFailure,
        signal,
      ),
  });
}
export const recordActorsQuery = queryOptions({
  queryKey: ["record-actors"],
  staleTime: 60_000,
  queryFn: ({ signal }) => apiRequest((options) => listRecordActors(options), readFailure, signal),
});
export function recordQuery(id: string) {
  return queryOptions({
    queryKey: ["record", id],
    queryFn: ({ signal }) => apiRequest((options) => getRecord({ path: { id }, ...options }), readFailure, signal),
  });
}
