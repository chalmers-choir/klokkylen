import { answers, type Check, checkReuseMs as reuseMs } from "@chalmers-choir/maintenance/checks";

/**
 * Whether Klokkylen can use what its features need, for the Ops feature-health API. A feature
 * without its settings is reported as turned off.
 */
export function createFeatureChecks({
  database,
  origin,
  issuer,
  storage,
}: {
  database: () => PromiseLike<unknown>;
  origin?: string;
  issuer?: string;
  storage?: { check(): Promise<void> };
}): Check[] {
  return [
    { feature: "database", run: database, reuseMs },
    // Through the proxy and the web container, as a member would.
    { feature: "public-address", run: origin ? answers(new URL("/api/health", origin)) : undefined, reuseMs },
    { feature: "hub-sign-in", run: issuer ? answers(`${issuer}/.well-known/openid-configuration`) : undefined, reuseMs },
    { feature: "storage", run: storage?.check, reuseMs },
  ];
}
