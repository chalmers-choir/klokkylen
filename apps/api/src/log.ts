import { createLogger } from "@chalmers-choir/logging";
import type { PublicRuntime } from "@chalmers-choir/runtime";

/** Pass IDs and counts as fields, never names, email addresses or request bodies. Pass a caught error as `err`. */
export const log = createLogger({ service: "klokkylen" });

/** Use validated metadata after startup; preserve the bootstrap logger for early failures and CLI calls. */
export function configureLog(runtime: PublicRuntime) {
  Object.assign(log, createLogger({ runtime }));
}
