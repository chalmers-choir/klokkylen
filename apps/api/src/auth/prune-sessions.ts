import { drizzle } from "drizzle-orm/postgres-js";
import { openDatabase } from "../db/connection";
import { log } from "../log";
import { reportError } from "../telemetry";
import { pruneExpiredSessions } from "./sessions";

const client = openDatabase(process.env);
if (!client) throw new Error("Set DATABASE_URL to the Klokkylen database.");

try {
  const result = await pruneExpiredSessions(drizzle({ client }));
  log.info("expired-sessions-pruned", { count: result.count });
} catch (error) {
  reportError(error);
  process.exitCode = 1;
} finally {
  await client.end();
}
