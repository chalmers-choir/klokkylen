import { createServiceVerifier } from "@chalmers-choir/api";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import type { CheckRunner } from "@chalmers-choir/maintenance/checks";
import type { DiagnosticEnvironment } from "@chalmers-choir/maintenance/diagnostics";
import type { ApplicationRuntime, PublicRuntime } from "@chalmers-choir/runtime";
import type { ReceiptFiles } from "../stock-purchases/receipt-storage";
import { storageDiagnostics } from "./diagnostics";

export type OpsReceiver = {
  runtime: PublicRuntime & { environment: DiagnosticEnvironment };
  verify: ReturnType<typeof createServiceVerifier>;
  checks: CheckRunner;
  diagnostics: ReturnType<typeof storageDiagnostics>;
};

type VerifierFetch = NonNullable<Parameters<typeof createServiceVerifier>[1]>["fetch"];

export function createOpsReceiver(
  runtime: ApplicationRuntime,
  { issuer, clientId }: { issuer?: string; clientId?: string },
  checks: CheckRunner,
  storage?: Pick<ReceiptFiles, "diagnostics">,
  fetch: VerifierFetch = fetchWithRequestId,
): OpsReceiver | undefined {
  if (!clientId) return undefined;
  if (runtime.appId !== "klokkylen" || runtime.mode !== "deployed" || !issuer || clientId.trim() !== clientId || /\s/.test(clientId))
    throw Error("Invalid DIAGNOSTICS_CLIENT_ID configuration");

  // The issuer has already been validated by the Hub sign-in configuration. The receiver uses
  // the exact environment's public origin and machine client ID, never a browser cookie.
  const verify = createServiceVerifier(
    {
      issuer,
      resource: runtime.origin,
      clientId,
      scope: "api:klokkylen.diagnostics.read",
    },
    { fetch },
  );
  return {
    runtime: { ...runtime.public, environment: runtime.environment },
    verify,
    checks,
    diagnostics: storageDiagnostics(storage),
  };
}
