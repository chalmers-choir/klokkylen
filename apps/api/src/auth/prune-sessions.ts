import { drizzle } from "drizzle-orm/postgres-js";
import { openDatabase } from "../db/connection";
import { log } from "../log";
import { pruneExpiredSessions, pruneExpiredAuthEvents } from "./sessions";

const client = openDatabase(process.env);
if (!client) throw new Error("Set DATABASE_URL to the Klokkylen database.");

const started = performance.now();
try {
  const db = drizzle({ client });
  const result = await pruneExpiredSessions(db);
  await pruneExpiredAuthEvents(db);
  log.info("job.completed", { job: "session_cleanup", durationMs: Math.round(performance.now() - started), sessions: result.count });
} catch (error) {
  log.error("job.failed", { job: "session_cleanup", err: error });
  process.exitCode = 1;
} finally {
  await client.end();
}
