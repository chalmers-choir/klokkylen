import { desc, sql } from "drizzle-orm";
import { records } from "../db/schema";

/** One page of a record list, as `readListPage` reads it from the query. */
export type ListPage = { limit: number; before?: string };

/** Record lists show the newest record first; ties fall back to save time and then id so pages never overlap. */
export const newestRecordsFirst = [desc(records.effectiveAt), desc(records.recordedAt), desc(records.id)];

/** Keeps the records that come after the cursor record in newest-first order. None when the cursor record is unknown. */
export function afterRecord(before: string | undefined) {
  if (!before) return undefined;
  return sql`(${records.effectiveAt}, ${records.recordedAt}, ${records.id}) < (
    select cursor.effective_at, cursor.recorded_at, cursor.id from klokkylen.records cursor where cursor.id = ${before}::uuid
  )`;
}
