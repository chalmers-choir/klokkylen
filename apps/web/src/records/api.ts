import { recordPaths, type RecordErrorCode, type VoidRecordBody } from "@klokkylen/contracts/ledger";
import { isRecordActorList, isRecordDetail, isRecordList, isVoidedRecord } from "@klokkylen/contracts/ledger-wire";
import { infiniteQueryOptions, keepPreviousData, queryOptions } from "@tanstack/react-query";
import { ApiError, apiRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { listPagePath, listPaging, pageQueryRefresh } from "~/shared/page-query";
import type { RecordLogFilters } from "./search";

const fallback = "Det gick inte att makulera. Försök igen.";

const messages: ReadonlyMap<string, string> = new Map<RecordErrorCode, string>([
  ["OPERATION_KEY_CONFLICT", "Försöket matchar en tidigare begäran. Läs in händelsen igen innan du försöker på nytt."],
  ["INVALID_INPUT", "Anledningen får vara högst 500 tecken."],
  ["NOT_FOUND", "Händelsen finns inte."],
  ["REASON_REQUIRED", "Ange en anledning till makuleringen."],
  ["RECORD_ALREADY_VOID", "Händelsen är redan makulerad."],
]);

/** Voids (Makulera) a saved record of any kind with a reason. */
export async function voidRecord(id: string, body: VoidRecordBody) {
  const path = recordPaths.base + recordPaths.void.replace(":id", encodeURIComponent(id));
  return submitInventoryOperation(path, body, async (request) => {
    let data: unknown;
    try {
      data = await apiRequest(path, fallback, request);
    } catch (error) {
      if (error instanceof TypeError) throw new Error(fallback, { cause: error });
      if (error instanceof SyntaxError) throw invalidResponse();
      if (!(error instanceof ApiError)) throw error;
      const message = messages.get(error.code ?? "") ?? (error.status === 401 || error.status === 403 ? error.message : fallback);
      throw new ApiError(message, error.status, error.code);
    }
    if (!isVoidedRecord(data)) throw invalidResponse();
    return data;
  });
}

function invalidResponse() {
  return new ApiError("Det gick inte att läsa makuleringen. Läs in sidan igen.", 502, "INVALID_RESPONSE");
}

async function readRecord<T>(path: string, check: (value: unknown) => value is T, signal: AbortSignal): Promise<T> {
  let data: unknown;
  try {
    data = await apiRequest(path, "Det gick inte att läsa händelserna.", { signal });
  } catch (error) {
    if (error instanceof SyntaxError) throw invalidResponse();
    throw error;
  }
  if (!check(data)) throw invalidResponse();
  return data;
}

function recordFiltersParams(filters: RecordLogFilters) {
  const params = new URLSearchParams();
  const add = (name: string, values: readonly string[] | string | undefined) => {
    for (const value of typeof values === "string" ? [values] : (values ?? [])) params.append(name, value);
  };
  add("q", filters.q);
  add("kind", filters.kinds);
  add("status", filters.status);
  add("by", filters.by);
  add("product", filters.products);
  add("tag", filters.tags);
  add("range", filters.range);
  add("from", filters.from);
  add("through", filters.through);
  if (filters.liquor) params.set("liquor", "1");
  return params;
}

export function recordsCsvUrl(filters: RecordLogFilters) {
  return `/api${recordPaths.base}/export.csv?${recordFiltersParams(filters)}`;
}

/** The record log, a page at a time. Each page after the first continues after the last record of the one before. */
export function recordsQuery(filters: RecordLogFilters) {
  return infiniteQueryOptions({
    ...pageQueryRefresh,
    ...listPaging,
    queryKey: ["records", filters],
    placeholderData: keepPreviousData,
    queryFn: ({ signal, pageParam }) =>
      readRecord(listPagePath(recordPaths.base, pageParam, recordFiltersParams(filters)), isRecordList, signal),
  });
}
export const recordActorsQuery = queryOptions({
  queryKey: ["record-actors"],
  staleTime: 60_000,
  queryFn: ({ signal }) => readRecord(`${recordPaths.base}/actors`, isRecordActorList, signal),
});
export function recordQuery(id: string) {
  return queryOptions({
    queryKey: ["record", id],
    queryFn: ({ signal }) => readRecord(`${recordPaths.base}/${encodeURIComponent(id)}`, isRecordDetail, signal),
  });
}
