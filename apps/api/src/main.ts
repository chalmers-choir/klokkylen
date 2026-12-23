import { drizzle } from "drizzle-orm/postgres-js";
import { createApp } from "./app";
import { createAccess } from "./auth";
import { hubStatus } from "./auth/hub";
import { openDatabase } from "./db/connection";
import { readPort, readRelease } from "./runtime";
import { cleanReceipts, receiptStatus, receiptStorage } from "./stock-purchases/receipt-storage";
import { observeWork, reportError, type Observe } from "./telemetry";

// Docker kills a container 10 seconds after asking it to stop.
const shutdownLimitMs = 8000;

// Invalid configuration stops the API here, before it listens.
const release = readRelease(process.env);
const port = readPort(process.env);
const client = openDatabase(process.env);
if (!client) throw new Error("DATABASE_URL is required");
const storage = receiptStorage(process.env);
const observe: Observe = (event) => console.log(JSON.stringify(event));
const app = createApp(client, {
  release,
  receiptStorage: storage,
  ...createAccess(client, process.env),
  trustedOrigins: process.env.KLOKKYLEN_ORIGIN ? [new URL(process.env.KLOKKYLEN_ORIGIN).origin] : [],
  observe,
});

const server = Bun.serve({ hostname: process.env.API_HOST ?? "127.0.0.1", port, fetch: app.fetch });

let stopping = false;
let nextSweep: Timer | undefined;
let sweeping: Promise<void> | undefined;
if (storage) {
  const db = drizzle({ client });
  const sweep = () => {
    sweeping = observeWork(observe, () => cleanReceipts(db, storage).catch(reportError)).then(() => {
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

console.log(`API listening on ${server.url}`);
console.log(
  [
    `Klokkylən ${release.version} (${release.environment ?? "environment not set"}) — features`,
    "✓ Database",
    hubStatus(process.env),
    receiptStatus(process.env),
  ].join("\n"),
);
