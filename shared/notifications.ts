import * as z from "zod";

/** What an admin can be notified about. CSK Hub stores choices under these names, so renaming one resets it. */
export const notificationCategories = ["empty-report", "wish"] as const;
export type NotificationCategory = (typeof notificationCategories)[number];

export const notificationChoicesSchema = z.object({ "empty-report": z.boolean(), wish: z.boolean() });
export type NotificationChoices = z.output<typeof notificationChoicesSchema>;

export const notificationSettingsSchema = z.object({
  /** Null when this installation or account can't get notifications from CSK Hub. */
  settings: z
    .object({
      choices: notificationChoicesSchema,
      /** Where push notifications are turned on for each device. */
      hubSettingsUrl: z.string(),
    })
    .nullable(),
});
