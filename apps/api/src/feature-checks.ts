import { answers, type Check } from "@chalmers-choir/maintenance/checks";

/**
 * Whether Klokkylen can use what its features need, for the health page in Grafana. A feature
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
  storage?: Pick<Bun.S3Client, "list">;
}): Check[] {
  return [
    { feature: "database", run: database },
    // Through the proxy and the web container, as a member would.
    { feature: "public-address", run: origin ? answers(new URL("/api/health", origin)) : undefined },
    { feature: "hub-sign-in", run: issuer ? answers(`${issuer}/.well-known/openid-configuration`) : undefined },
    { feature: "storage", run: storage && (() => storage.list({ maxKeys: 1 })) },
  ];
}
