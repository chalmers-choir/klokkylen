import type { NotificationCategory } from "@klokkylen/contracts/notifications";
import { eq, lt, lte, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { notificationGroups } from "../db/schema";
import { log } from "../log";
import type { NotificationHub } from "./hub";
import { describeWaiting } from "./messages";

// Reports and wishes wait in a group from the first one, and the group is sent as one notification.
const groupingWindow = sql`interval '10 minutes'`;
const retryDelay = sql`interval '10 minutes'`;
// Hub remembers a notification for seven days, so every retry must come well within that.
const giveUpAfter = sql`interval '1 day'`;

/**
 * Adds an Empty report or a wished product to the next notification. Call it in the transaction that saves the
 * report or wish, so that neither is saved without the other.
 */
export async function groupForAdmins(tx: PostgresJsDatabase, category: NotificationCategory, subjectId: string) {
  await tx
    .insert(notificationGroups)
    .values({ category, subjectIds: [subjectId], nextAttemptAt: sql`now() + ${groupingWindow}` })
    .onConflictDoUpdate({
      target: notificationGroups.category,
      targetWhere: eq(notificationGroups.sealed, false),
      set: { subjectIds: sql`${notificationGroups.subjectIds} || excluded.subject_ids` },
    });
}

export type GroupForAdmins = typeof groupForAdmins;

/** Sends every group whose window has passed. A group that fails stays for a later attempt. */
export async function sendDueGroups(db: PostgresJsDatabase, hub: Pick<NotificationHub, "adminIds" | "notify">) {
  const abandoned = await db
    .delete(notificationGroups)
    .where(lt(notificationGroups.createdAt, sql`now() - ${giveUpAfter}`))
    .returning({ id: notificationGroups.id });
  for (const { id } of abandoned) log.error("admin_notification.abandoned", { notificationId: id });

  // Sealing starts a new group for later reports. Moving the next attempt keeps another process from sending this one.
  const due = await db
    .update(notificationGroups)
    .set({ sealed: true, nextAttemptAt: sql`now() + ${retryDelay}` })
    .where(lte(notificationGroups.nextAttemptAt, sql`now()`))
    .returning();

  for (const group of due) {
    try {
      const message = await describeWaiting[group.category](db, group.subjectIds);
      const adminIds = message ? await hub.adminIds() : [];
      if (message && adminIds.length) {
        await hub.notify(adminIds, { ...message, category: group.category, idempotencyKey: group.id });
        log.info("admin_notification.sent", { notificationId: group.id, category: group.category, count: group.subjectIds.length });
      }
      await db.delete(notificationGroups).where(eq(notificationGroups.id, group.id));
    } catch (error) {
      log.error("admin_notification.failed", { notificationId: group.id, category: group.category, err: error });
    }
  }
}
