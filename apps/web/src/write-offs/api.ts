import type { SaveWriteOffBody, WriteOffErrorCode, WriteOffKind } from "@klokkylen/contracts/write-offs";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import {
  getRepresentation,
  getWaste,
  listRepresentation,
  listWaste,
  saveRepresentation,
  saveWaste,
  type SaveRepresentationData,
  type SaveWasteData,
} from "~/api/generated";
import { listPage, listPaging, pageQueryRefresh } from "~/api/page-query";
import { apiRequest } from "~/api/request";
import { submitInventoryOperation } from "~/inventory/operation";

const failures = {
  fallback: "Det gick inte att nå svinn och representation. Försök igen.",
  invalid: "Det gick inte att läsa uppgifterna. Försök igen.",
  messages: {
    OPERATION_KEY_CONFLICT: "Sparförsöket matchar en tidigare begäran. Kontrollera listan innan du försöker igen.",
    INVALID_INPUT: "Kontrollera uppgifterna och försök igen.",
    NOT_FOUND: "Händelsen eller drycken finns inte.",
    FUTURE_EFFECTIVE_TIME: "Tiden kan vara högst fem minuter fram i tiden.",
    REASON_REQUIRED: "Ange en anledning när tiden är mer än 7 dagar bakåt i tiden.",
    RECORD_ALREADY_VOID: "Händelsen är redan makulerad.",
  } satisfies Partial<Record<WriteOffErrorCode, string>>,
};

/** One kind's write-offs, newest first, a page at a time. */
export function writeOffsQuery(kind: WriteOffKind) {
  const list = kind === "waste" ? listWaste : listRepresentation;
  return infiniteQueryOptions({
    ...pageQueryRefresh,
    ...listPaging,
    queryKey: ["write-offs", kind],
    queryFn: ({ signal, pageParam }) => apiRequest((options) => list({ query: listPage(pageParam), ...options }), failures, signal),
  });
}

export function writeOffQuery(kind: WriteOffKind, id: string) {
  const get = kind === "waste" ? getWaste : getRepresentation;
  return queryOptions({
    queryKey: [...writeOffsQuery(kind).queryKey, id],
    queryFn: ({ signal }) => apiRequest((options) => get({ path: { id }, ...options }), failures, signal),
    staleTime: pageQueryRefresh.staleTime,
  });
}

export function saveWriteOff(kind: WriteOffKind, body: SaveWriteOffBody) {
  return submitInventoryOperation(`/${kind}`, body, (headers) =>
    apiRequest(
      (options) =>
        // The API refuses a Svinn without a reason and a Representation with one.
        kind === "waste"
          ? saveWaste({ body: body as SaveWasteData["body"], headers, ...options })
          : saveRepresentation({ body: body as SaveRepresentationData["body"], headers, ...options }),
      failures,
    ),
  );
}
