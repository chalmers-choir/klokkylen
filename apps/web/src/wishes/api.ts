import type { WireSchema } from "@klokkylen/contracts/http-values";
import { checkedRequest } from "~/api/request";

export function wishRequest<S extends WireSchema>(schema: S, path: string, init?: RequestInit) {
  return checkedRequest(schema, "/wishes" + path, "Det gick inte att nå önskemålen. Försök igen.", init);
}
