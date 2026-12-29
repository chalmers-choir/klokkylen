import { logCrashes, withLogContext } from "@chalmers-choir/logging";
import { reportChecks } from "@chalmers-choir/maintenance/checks";
import { drizzle } from "drizzle-orm/postgres-js";
import { createApp } from "./app";
import { createAccess } from "./auth";
import { configureHub } from "./auth/hub";
import { sessionStore } from "./auth/sessions";
import { openDatabase } from "./db/connection";
import { createFeatureChecks } from "./feature-checks";
import { log } from "./log";
import { readPort, readRelease } from "./runtime";
import { receiptFiles } from "./stock-purchases/receipt-storage";
import { receiptStorage, receiptStatus } from "./storage";

// Docker kills a container 10 seconds after asking it to stop.
const shutdownLimitMs = 8000;

logCrashes(log);

const { env } = process;

// Invalid configuration stops the API here, before it listens.
const release = readRelease(env);
const port = readPort(env);
const client = openDatabase(env);
if (!client) throw new Error("DATABASE_URL is required");
const auth = configureHub(env, sessionStore(drizzle({ client })).consumeLogin);
const objects = receiptStorage(env);
const storage = objects && receiptFiles(drizzle({ client }), objects);
const app = createApp(client, {
  release,
  receiptStorage: storage,
  ...createAccess(client, env, auth),
  trustedOrigins: auth.origin ? [auth.origin.origin] : [],
});

const server = Bun.serve({ hostname: env.API_HOST ?? "127.0.0.1", port, fetch: app.fetch });

let stopping = false;
let nextSweep: Timer | undefined;
let sweeping: Promise<void> | undefined;
if (storage) {
  const sweep = () => {
    sweeping = withLogContext({ requestId: crypto.randomUUID() }, () =>
      storage.cleanup().catch((error: unknown) => log.error("job.failed", { job: "receipt_cleanup", err: error })),
    ).then(() => {
      if (!stopping) nextSweep = setTimeout(sweep, 60 * 60 * 1000);
    });
  };
  sweep();
}

// Deployed stacks only: the health page in Grafana reads these.
const stopChecks =
  env.NODE_ENV === "production"
    ? reportChecks(
        createFeatureChecks({
          database: () => client`select 1`,
          origin: auth.origin?.origin,
          issuer: auth.hub?.issuer,
          storage,
        }),
        (result) => log.info("feature.checked", result),
      )
    : undefined;

/** Finishes requests and work in progress, then closes the database. */
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info("app.stopping", { signal });
  setTimeout(() => {
    log.error("app.stop_forced", { afterMs: shutdownLimitMs });
    process.exit(1);
  }, shutdownLimitMs).unref();
  clearTimeout(nextSweep);
  stopChecks?.();
  await Promise.all([server.stop(), sweeping]);
  await client!.end();
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

log.info("app.started", {
  url: server.url.href,
  features: ["✓ Database", auth.status, receiptStatus(objects)],
});
