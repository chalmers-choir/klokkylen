import type { NotificationChoices } from "@klokkylen/contracts/notifications";
import { mutationOptions, queryOptions, type QueryClient } from "@tanstack/react-query";
import { getNotificationSettings, saveNotificationChoices } from "~/api/generated";
import { apiRequest } from "~/api/request";

export const notificationSettingsQuery = queryOptions({
  queryKey: ["notification-settings"],
  queryFn: ({ signal }) =>
    apiRequest((options) => getNotificationSettings(options), "Det gick inte att läsa in notisinställningarna. Försök igen.", signal),
});

export function saveChoicesOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationFn: (choices: NotificationChoices) =>
      apiRequest(
        (options) => saveNotificationChoices({ body: choices, ...options }),
        "Det gick inte att spara notisinställningarna. Försök igen.",
      ),
    onSuccess: (choices) =>
      queryClient.setQueryData(notificationSettingsQuery.queryKey, (current) =>
        current?.settings ? { settings: { ...current.settings, choices } } : current,
      ),
  });
}
