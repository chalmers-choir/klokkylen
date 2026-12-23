import { createLogger } from "@chalmers-choir/logging";

/** Pass IDs and counts as fields, never names, email addresses or request bodies. Pass a caught error as `err`. */
export const log = createLogger({ service: "klokkylen" });
