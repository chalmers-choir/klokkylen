import { parseStockCountBody } from "@klokkylen/contracts/stock-count-wire";
import { RequestError } from "../http-input";

export function readStockCountBody(body: unknown) {
  const result = parseStockCountBody(body);
  if ("error" in result) throw new RequestError(result.error, result.status);
  return result.value;
}
