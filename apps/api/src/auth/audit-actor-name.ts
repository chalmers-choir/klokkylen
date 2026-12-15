import { sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

/** The actor's display name as snapshotted on the row when it was written. */
export function auditActorName(snapshot: PgColumn) {
  return sql<string | null>`${snapshot}`;
}
