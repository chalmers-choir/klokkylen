import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Spinner } from "~/shared/ui/spinner";

export function RoutePending() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 text-center">
      <Spinner aria-hidden="true" className="size-6 text-muted-foreground" />
      <p role="status" className="text-base font-medium">
        Läser in sidan…
      </p>
    </div>
  );
}

export function RouteError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="layout-width py-6">
      <Alert variant="destructive">
        <AlertTitle>{error instanceof Error ? error.message : "Det gick inte att läsa in sidan."}</AlertTitle>
        <Button variant="link" className="w-fit px-0" onClick={() => void router.invalidate()}>
          Försök igen
        </Button>
      </Alert>
    </div>
  );
}

export function RouteMissing() {
  return (
    <div className="py-6">
      <h1>Sidan finns inte</h1>
      <Link to="/" className="text-primary underline">
        Till kylen
      </Link>
    </div>
  );
}
