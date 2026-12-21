import { drizzle } from "drizzle-orm/postgres-js";
import { createApp } from "./app";
import { createAccess } from "./auth";
import { hubStatus } from "./auth/hub";
import { openDatabase } from "./db/connection";
import { receiptStorage, cleanReceipts } from "./stock-purchases/receipt-storage";
import { reportError } from "./telemetry";

const client = openDatabase(process.env);
if (!client) throw new Error("DATABASE_URL is required");
const storage = receiptStorage(process.env);
if (storage) {
  const db = drizzle({ client });
  async function sweep() {
    try {
      await cleanReceipts(db, storage!);
    } catch (error) {
      reportError(error);
    }
    setTimeout(sweep, 60000).unref();
  }
  void sweep();
}
const app = createApp(client, {
  receiptStorage: storage,
  ...createAccess(client, process.env),
  trustedOrigins: process.env.KLOKKYLEN_ORIGIN ? [new URL(process.env.KLOKKYLEN_ORIGIN).origin] : [],
  observe: (event) => console.log(JSON.stringify(event)),
});

const server = Bun.serve({
  hostname: process.env.API_HOST ?? "127.0.0.1",
  port: Number(process.env.API_PORT ?? 3000),
  fetch: app.fetch,
});

console.log(`API listening on ${server.url}`);

console.log([`Klokkylən ${process.env.APP_VERSION ?? "dev"} — features`, "✓ Database", hubStatus(process.env)].join("\n"));
