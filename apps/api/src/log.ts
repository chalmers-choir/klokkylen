import { createLogger } from "@chalmers-choir/logging";

/** Pass IDs and counts as fields, never error messages, names or email addresses. */
export const log = createLogger({ service: "klokkylen" });
