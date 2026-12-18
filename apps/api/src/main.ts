import { createApp } from "./app";
import { createAccess } from "./auth";
import { openDatabase } from "./db/connection";

const client = openDatabase(process.env);
const app = createApp(client, {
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
