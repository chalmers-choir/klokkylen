import { createFileRoute } from "@tanstack/react-router";
import { Changelog } from "~/changelog/whats-new";

export const Route = createFileRoute("/changelog")({
  component: ChangelogPage,
});

function ChangelogPage() {
  const { session } = Route.useRouteContext();
  return <Changelog admin={session?.admin ?? false} />;
}
