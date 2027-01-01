import { memoryStorage } from "@chalmers-choir/storage";
// The API for `bun run test:e2e`: local sign-in in a disposable database. The deployed API never runs this file, so
// its own check that local sign-in only uses the development database stays strict.
import { createApp } from "./app";
import { accessWith } from "./auth";
import { testDatabase } from "./db/test-database";
import { configureLog } from "./log";
import { defaultPort, readRuntime } from "./runtime";

const { runtime, release } = readRuntime(process.env);
configureLog(runtime.public);

const client = testDatabase();
const app = createApp(client, {
  release,
  browserErrorOrigin: runtime.origin,
  productStorage: memoryStorage(),
  ...accessWith(client, { hub: undefined, localSignIn: true }),
});
Bun.serve({ hostname: "127.0.0.1", port: runtime.port ?? defaultPort, fetch: app.fetch });
