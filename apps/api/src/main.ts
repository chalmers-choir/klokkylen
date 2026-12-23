import { withLogContext } from "@chalmers-choir/logging";
import { drizzle } from "drizzle-orm/postgres-js";
import { createApp } from "./app";
import { createAccess } from "./auth";
import { hubStatus } from "./auth/hub";
import { openDatabase } from "./db/connection";
import { log } from "./log";
import { readPort, readRelease } from "./runtime";
import { cleanReceipts, receiptStatus, receiptStorage } from "./stock-purchases/receipt-storage";
import { reportError } from "./telemetry";

// Docker kills a container 10 seconds after asking it to stop.
const shutdownLimitMs = 8000;

// Invalid configuration stops the API here, before it listens.
const release = readRelease(process.env);
const port = readPort(process.env);
const client = openDatabase(process.env);
if (!client) throw new Error("DATABASE_URL is required");
const storage = receiptStorage(process.env);
const app = createApp(client, {
  release,
  receiptStorage: storage,
  ...createAccess(client, process.env),
  trustedOrigins: process.env.KLOKKYLEN_ORIGIN ? [new URL(process.env.KLOKKYLEN_ORIGIN).origin] : [],
});

const server = Bun.serve({ hostname: process.env.API_HOST ?? "127.0.0.1", port, fetch: app.fetch });

let stopping = false;
let nextSweep: Timer | undefined;
let sweeping: Promise<void> | undefined;
if (storage) {
  const db = drizzle({ client });
  const sweep = () => {
    sweeping = withLogContext({ requestId: crypto.randomUUID() }, () => cleanReceipts(db, storage).catch(reportError)).then(() => {
      if (!stopping) nextSweep = setTimeout(sweep, 60000);
    });
  };
  sweep();
}

/** Finishes requests and work in progress, then closes the database. */
async function shutdown() {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(1), shutdownLimitMs).unref();
  clearTimeout(nextSweep);
  await Promise.all([server.stop(), sweeping]);
  await client!.end();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

log.info("api-started", {
  url: server.url.href,
  features: ["✓ Database", hubStatus(process.env), receiptStatus(process.env)],
});
