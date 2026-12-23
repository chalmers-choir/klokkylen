// The API for `bun run test:e2e`: local sign-in in a disposable database. The deployed API never runs this file, so
// its own check that local sign-in only uses the development database stays strict.
import { createApp } from "./app";
import { accessWith } from "./auth";
import { testDatabase } from "./db/test-database";
import { readPort, readRelease } from "./runtime";

const client = testDatabase();
const app = createApp(client, {
  release: readRelease(process.env),
  ...accessWith(client, { hub: undefined, localSignIn: true }),
});
Bun.serve({ hostname: "127.0.0.1", port: readPort(process.env), fetch: app.fetch });
