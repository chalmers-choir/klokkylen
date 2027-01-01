import { withLogContext } from "@chalmers-choir/logging";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { log } from "../log";
import { sendDueGroups } from "./groups";
import type { NotificationHub } from "./hub";

const intervalMs = 60_000;

/** Sends due notifications every minute. `stop` waits for a send in progress. */
export function startNotificationJob(db: PostgresJsDatabase, hub: NotificationHub) {
  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    running ??= withLogContext({ requestId: crypto.randomUUID() }, () =>
      sendDueGroups(db, hub)
        .catch((error: unknown) => log.error("job.failed", { job: "admin_notifications", err: error }))
        .finally(() => (running = undefined)),
    );
  }, intervalMs);
  return {
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}
