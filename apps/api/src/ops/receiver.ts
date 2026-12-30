import { applicationApi } from "@chalmers-choir/api";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import type { CheckRunner } from "@chalmers-choir/maintenance/checks";
import type { DiagnosticEnvironment } from "@chalmers-choir/maintenance/diagnostics";
import type { ApplicationRuntime, PublicRuntime } from "@chalmers-choir/runtime";
import type { ReceiptFiles } from "../stock-purchases/receipt-storage";
import { storageDiagnostics } from "./diagnostics";
import { storageCommands } from "./maintenance";

type Verifier = ReturnType<typeof applicationApi>["verifier"];

export type OpsReceiver = {
  runtime: PublicRuntime & { environment: DiagnosticEnvironment };
  verify: ReturnType<Verifier>;
  verifyStorageCleanup: ReturnType<Verifier>;
  commands: ReturnType<typeof storageCommands>;
  checks: CheckRunner;
  diagnostics: ReturnType<typeof storageDiagnostics>;
};

type VerifierFetch = NonNullable<Parameters<Verifier>[1]>["fetch"];

export function createOpsReceiver(
  runtime: ApplicationRuntime,
  env: NodeJS.ProcessEnv,
  checks: CheckRunner,
  storage?: Pick<ReceiptFiles, "diagnostics" | "cleanup">,
  fetch: VerifierFetch = fetchWithRequestId,
): OpsReceiver | undefined {
  if (runtime.appId !== "klokkylen" || runtime.mode !== "deployed") return undefined;

  const api = applicationApi(runtime, { env });
  const actual: OpsReceiver["runtime"] = { ...runtime.public, environment: runtime.environment };
  return {
    runtime: actual,
    verify: api.verifier("api:klokkylen.diagnostics.read", { fetch }),
    verifyStorageCleanup: api.verifier("api:klokkylen.maintenance.storage-cleanup.run", { fetch }),
    commands: storageCommands(actual, storage),
    checks,
    diagnostics: storageDiagnostics(storage),
  };
}
