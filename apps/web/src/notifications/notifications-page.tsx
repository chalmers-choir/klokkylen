import { notificationCategories, type NotificationCategory, type NotificationChoices } from "@klokkylen/contracts/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Checkbox } from "~/shared/ui/checkbox";
import { EmptyState } from "~/shared/ui/empty-state";
import { PageHeader } from "~/shared/ui/page-header";
import { notificationSettingsQuery, saveChoicesOptions } from "./api";

const labels: Record<NotificationCategory, { title: string; description: string }> = {
  "empty-report": { title: "Rapporterat som slut", description: "När en medlem rapporterar att en dryck är slut." },
  wish: { title: "Önskemål", description: "När en medlem önskar en dryck." },
};

export function NotificationsPage() {
  const { data, isPending, error, refetch } = useQuery(notificationSettingsQuery);
  return (
    <>
      <PageHeader title="Notiser" />
      {isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Läser in notisinställningar…
        </p>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertTitle>{error.message}</AlertTitle>
          <Button variant="link" onClick={() => void refetch()}>
            Försök igen
          </Button>
        </Alert>
      )}
      {data && !data.settings && <EmptyState>Notiser går inte att använda här.</EmptyState>}
      {data?.settings && (
        <div className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            Notiserna skickas av CSK Hub.{" "}
            <a href={data.settings.hubSettingsUrl} target="_blank" rel="noreferrer" className="underline underline-offset-4">
              Aktivera pushnotiser i Hub
            </a>{" "}
            på varje enhet där du vill ha dem.
          </p>
          <Choices saved={data.settings.choices} />
        </div>
      )}
    </>
  );
}

function Choices({ saved }: { saved: NotificationChoices }) {
  const save = useMutation(saveChoicesOptions(useQueryClient()));
  const choices = save.isPending ? save.variables : saved;
  return (
    <>
      <ul className="divide-y rounded-xl border bg-card px-4 sm:px-5">
        {notificationCategories.map((category) => {
          const { title, description } = labels[category];
          return (
            <li key={category}>
              <label className="flex items-center gap-3 py-4">
                <Checkbox
                  className="size-6"
                  checked={choices[category]}
                  disabled={save.isPending}
                  onCheckedChange={(checked) => save.mutate({ ...saved, [category]: checked })}
                  aria-describedby={`${category}-description`}
                  aria-label={title}
                />
                <span className="min-w-0">
                  <span className="block font-medium">{title}</span>
                  <span id={`${category}-description`} className="block text-sm text-muted-foreground">
                    {description}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted-foreground">Det som kommer in inom tio minuter samlas i en och samma notis.</p>
      {save.isError && (
        <p role="alert" className="text-sm text-destructive">
          {save.error.message}
        </p>
      )}
    </>
  );
}
