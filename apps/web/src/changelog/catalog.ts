import { useEnvironment } from "~/api/environment";
import { selectReleases } from "./releases";

// Embedded by vite.config.ts.
declare const KLOKKYLEN_RELEASES: unknown[];
declare const KLOKKYLEN_VERSION: string;

export function useReleases() {
  // Betas stay hidden until the API says this deployment may show them.
  const environment = useEnvironment() ?? "production";
  return selectReleases(KLOKKYLEN_RELEASES, { version: KLOKKYLEN_VERSION, environment });
}
