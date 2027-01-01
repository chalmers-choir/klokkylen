import type { NotificationCategory } from "@klokkylen/contracts/notifications";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { log } from "../log";
import type { NotificationHub } from "./hub";
import { describeWaiting } from "./messages";

const groupingWindowMs = 60_000;

/**
 * Collects the Empty reports and wishes that come in within a minute of the first, and sends them as one notification.
 * Each is sent once: if that fails, admins still find the report or wish in Klokkylen.
 */
export function groupNotifications(db: PostgresJsDatabase, hub: Pick<NotificationHub, "adminIds" | "notify">, windowMs = groupingWindowMs) {
  const groups = new Map<NotificationCategory, { ids: string[]; timer: Timer }>();

  async function send(category: NotificationCategory) {
    const group = groups.get(category);
    if (!group) return;
    groups.delete(category);
    clearTimeout(group.timer);
    try {
      const message = await describeWaiting[category](db, group.ids);
      if (!message) return;
      const adminIds = await hub.adminIds();
      if (!adminIds.length) return;
      await hub.notify(adminIds, { ...message, category, idempotencyKey: crypto.randomUUID() });
      log.info("admin_notification.sent", { category, count: group.ids.length });
    } catch (error) {
      log.error("admin_notification.failed", { category, count: group.ids.length, err: error });
    }
  }

  return {
    /** Call it once the Empty report or wish is saved. `id` is the report's or the wish group's. */
    add(category: NotificationCategory, id: string) {
      const group = groups.get(category);
      if (group) group.ids.push(id);
      else groups.set(category, { ids: [id], timer: setTimeout(() => void send(category), windowMs) });
    },
    /** Sends what has been collected without waiting for the rest of the minute. */
    async flush() {
      await Promise.all([...groups.keys()].map(send));
    },
  };
}

export type NotificationGroups = ReturnType<typeof groupNotifications>;
