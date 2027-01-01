import type { NotificationCategory } from "@klokkylen/contracts/notifications";
import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { emptyReports, products, wishGroups } from "../db/schema";
import { pendingReport } from "../reports/reports";
import type { AdminNotification } from "./hub";

const maxBodyLength = 400;
const maxNamedDrinks = 3;
const list = new Intl.ListFormat("sv");

export type Message = Pick<AdminNotification, "title" | "body" | "path">;

/** Describes the reports or wishes that still wait for an admin, or nothing when all are handled. */
export const describeWaiting: Record<NotificationCategory, (db: PostgresJsDatabase, ids: string[]) => Promise<Message | undefined>> = {
  async "empty-report"(db, reportIds) {
    const drinks = await db
      .select({ name: products.name })
      .from(emptyReports)
      .innerJoin(products, eq(products.id, emptyReports.productId))
      .where(and(inArray(emptyReports.id, reportIds), pendingReport))
      .orderBy(asc(emptyReports.reportedAt), asc(emptyReports.id));
    if (!drinks.length) return undefined;
    return { title: "Rapporterat som slut", body: nameDrinks(drinks.map(({ name }) => name)), path: "/admin/reports" };
  },

  async wish(db, groupIds) {
    const [wished] = await db
      .select({ products: count() })
      .from(wishGroups)
      .where(and(inArray(wishGroups.id, groupIds), isNull(wishGroups.archivedAt)));
    if (!wished?.products) return undefined;
    const path = "/admin/shopping-list";
    if (wished.products === 1) return { title: "Nytt önskemål", body: "En dryck har önskats.", path };
    return { title: "Nya önskemål", body: `${wished.products} drycker har önskats.`, path };
  },
};

export function nameDrinks(names: string[]) {
  const named = names.length > maxNamedDrinks + 1 ? names.slice(0, maxNamedDrinks) : names;
  const rest = names.length - named.length;
  const body = list.format(rest ? [...named, `${rest} till`] : named);
  return body.length > maxBodyLength ? body.slice(0, maxBodyLength - 1) + "…" : body;
}
