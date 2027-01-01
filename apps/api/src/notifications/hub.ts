import { applicationApi } from "@chalmers-choir/api";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import { applicationOrigin, type ApplicationRuntime } from "@chalmers-choir/runtime";
import type { NotificationCategory, NotificationChoices } from "@klokkylen/contracts/notifications";
import * as z from "zod";
import { klokkylAdminRole } from "../auth/hub-roles";

const requestLimitMs = 5000;
const notificationsPath = "/api/v1/applications/klokkylen";

const accessSchema = z.object({ items: z.array(z.object({ userId: z.string(), roles: z.array(z.string()) })) });
const storedChoicesSchema = z.object({ categories: z.record(z.string(), z.boolean()) });

export type AdminNotification = {
  category: NotificationCategory;
  title: string;
  body: string;
  /** The Klokkylen page it opens. */
  path: string;
  /** Hub notifies each admin once per key, so a retry keeps the key. */
  idempotencyKey: string;
};

type Fetch = NonNullable<Parameters<ReturnType<typeof applicationApi>["client"]>[1]>["fetch"];

/** Sends notifications and keeps admins' choices through CSK Hub. Undefined without a deployed Service Client. */
export function createNotificationHub(runtime: ApplicationRuntime, env: NodeJS.ProcessEnv, fetch: Fetch = fetchWithRequestId) {
  if (runtime.mode !== "deployed") return undefined;
  const api = applicationApi(runtime, { env });
  const access = api.client({ target: "csk-hub", scope: "api:csk-hub.access.read" }, { fetch });
  const notifications = api.client({ target: "csk-hub", scope: "api:csk-hub.notifications.klokkylen.manage" }, { fetch });
  if (!access || !notifications) return undefined;

  const choicesPath = (hubUserId: string) => `${notificationsPath}/notification-preferences/${encodeURIComponent(hubUserId)}`;

  return {
    settingsUrl: applicationOrigin("csk-hub", runtime.environment) + "/me/settings",

    /** Hub User IDs of everyone who is an admin now, whether or not they have signed in to Klokkylen. */
    async adminIds() {
      const response = await request(access, "/api/v1/access?app=klokkylen");
      const { items } = accessSchema.parse(await response.json());
      return items.filter(({ roles }) => roles.includes(klokkylAdminRole)).map(({ userId }) => userId);
    },

    /** Hub leaves out everyone who hasn't opted in to the category. */
    async notify(userIds: string[], notification: AdminNotification) {
      await request(notifications, `${notificationsPath}/notifications`, "POST", { userIds, ...notification, enabledByDefault: false });
    },

    async readChoices(hubUserId: string): Promise<NotificationChoices> {
      const response = await request(notifications, choicesPath(hubUserId));
      const { categories } = storedChoicesSchema.parse(await response.json());
      return { "empty-report": categories["empty-report"] ?? false, wish: categories.wish ?? false };
    },

    async saveChoices(hubUserId: string, choices: NotificationChoices) {
      await request(notifications, choicesPath(hubUserId), "PUT", { categories: choices });
    },
  };
}

export type NotificationHub = NonNullable<ReturnType<typeof createNotificationHub>>;

type HubClient = NonNullable<ReturnType<ReturnType<typeof applicationApi>["client"]>>;

async function request(client: HubClient, path: string, method = "GET", body?: unknown) {
  const response = await client.request(path, {
    method,
    signal: AbortSignal.timeout(requestLimitMs),
    ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`CSK Hub answered ${response.status}`);
  return response;
}
