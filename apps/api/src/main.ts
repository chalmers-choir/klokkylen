import { logCrashes, withLogContext } from "@chalmers-choir/logging";
import { createCheckRunner } from "@chalmers-choir/maintenance/checks";
import { drizzle } from "drizzle-orm/postgres-js";
import { createApp } from "./app";
import { createAccess } from "./auth";
import { configureHub } from "./auth/hub";
import { sessionStore } from "./auth/sessions";
import { openDatabase } from "./db/connection";
import { createFeatureChecks } from "./feature-checks";
import { configureLog, log } from "./log";
import { groupNotifications } from "./notifications/groups";
import { createNotificationHub } from "./notifications/hub";
import { isStorageCleanupRequest } from "./ops/maintenance";
import { createOpsReceiver } from "./ops/receiver";
import { defaultPort, readRuntime } from "./runtime";
import { imageStorage, receiptStorage, receiptStatus } from "./storage";

// Docker kills a container 10 seconds after asking it to stop.
const shutdownLimitMs = 8000;

logCrashes(log);

const { env } = process;

// Invalid configuration stops the API here, before it listens.
const { runtime, release } = readRuntime(env);
configureLog(runtime.public);
const objects = receiptStorage(runtime, env);
const port = runtime.port ?? defaultPort;
const client = openDatabase(env);
if (!client) throw new Error("DATABASE_URL is required");
const authSessions = sessionStore(drizzle({ client }));
const auth = configureHub(runtime, env, authSessions.consumeLogin);
const storage = objects && imageStorage(drizzle({ client }), objects);
const checks = createCheckRunner(
  createFeatureChecks({
    database: () => client`select 1`,
    origin: runtime.origin,
    issuer: auth.hub?.issuer,
    storage,
  }),
);
const ops = createOpsReceiver(runtime, env, checks, storage);
const notificationHub = createNotificationHub(runtime, env);
const notifications = notificationHub && { hub: notificationHub, groups: groupNotifications(drizzle({ client }), notificationHub) };
const app = createApp(client, {
  notifications,
  ops,
  release,
  productStorage: objects,
  receiptStorage: storage?.receipts,
  ...createAccess(client, env, auth),
  trustedOrigins: runtime.origin ? [runtime.origin] : [],
  browserErrorOrigin: runtime.origin,
});

const server = Bun.serve({
  hostname: env.API_HOST ?? "127.0.0.1",
  port,
  fetch(request, server) {
    // Allow the bounded maintenance execution to report an uncertain timeout before HTTP closes.
    if (isStorageCleanupRequest(request.method, new URL(request.url).pathname)) server.timeout(request, 90);
    return app.fetch(request);
  },
});

let stopping = false;
const storageCleanup =
  storage &&
  withLogContext({ requestId: crypto.randomUUID() }, () =>
    storage
      .cleanup()
      .then((result) => log.info("job.completed", { job: "image_cleanup", ...result }))
      .catch((error: unknown) => log.error("job.failed", { job: "image_cleanup", err: error })),
  );

const authCleanup = withLogContext({ requestId: crypto.randomUUID() }, () =>
  authSessions
    .cleanup()
    .then((result) => log.info("job.completed", { job: "session_cleanup", ...result }))
    .catch((error: unknown) => log.error("job.failed", { job: "session_cleanup", err: error })),
);

/** Finishes requests and work in progress, then closes the database. */
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info("app.stopping", { signal });
  setTimeout(() => {
    log.error("app.stop_forced", { afterMs: shutdownLimitMs });
    process.exit(1);
  }, shutdownLimitMs).unref();
  await Promise.all([server.stop(), storageCleanup, authCleanup]);
  await notifications?.groups.flush();
  await client!.end();
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

log.info("app.started", {
  url: server.url.href,
  features: [
    "✓ Database",
    auth.status,
    receiptStatus(objects),
    notifications ? "✓ Admin notifications" : "✗ Admin notifications not configured",
  ],
});
