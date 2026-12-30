import { createServiceVerifier } from "@chalmers-choir/api";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import type { CheckRunner } from "@chalmers-choir/maintenance/checks";
import type { DiagnosticEnvironment } from "@chalmers-choir/maintenance/diagnostics";
import type { ApplicationRuntime, PublicRuntime } from "@chalmers-choir/runtime";
import type { ReceiptFiles } from "../stock-purchases/receipt-storage";
import { storageDiagnostics } from "./diagnostics";
import { storageCommands } from "./maintenance";

export type OpsReceiver = {
  runtime: PublicRuntime & { environment: DiagnosticEnvironment };
  verify: ReturnType<typeof createServiceVerifier>;
  verifyStorageCleanup: ReturnType<typeof createServiceVerifier>;
  commands: ReturnType<typeof storageCommands>;
  checks: CheckRunner;
  diagnostics: ReturnType<typeof storageDiagnostics>;
};

type VerifierFetch = NonNullable<Parameters<typeof createServiceVerifier>[1]>["fetch"];

export function createOpsReceiver(
  runtime: ApplicationRuntime,
  issuer: string | undefined,
  checks: CheckRunner,
  storage?: Pick<ReceiptFiles, "diagnostics" | "cleanup">,
  fetch: VerifierFetch = fetchWithRequestId,
): OpsReceiver | undefined {
  if (runtime.appId !== "klokkylen" || runtime.mode !== "deployed" || !issuer) return undefined;

  // The issuer has already been validated by the Hub sign-in configuration. The receiver uses
  // the exact environment's public origin and Hub-granted scope, never a browser cookie.
  const verify = createServiceVerifier(
    {
      issuer,
      resource: runtime.origin,
      scope: "api:klokkylen.diagnostics.read",
    },
    { fetch },
  );
  const verifyStorageCleanup = createServiceVerifier(
    {
      issuer,
      resource: runtime.origin,
      scope: "api:klokkylen.maintenance.storage-cleanup.run",
    },
    { fetch },
  );
  const actual: OpsReceiver["runtime"] = { ...runtime.public, environment: runtime.environment };
  return {
    runtime: actual,
    verify,
    verifyStorageCleanup,
    commands: storageCommands(actual, storage),
    checks,
    diagnostics: storageDiagnostics(storage),
  };
}
