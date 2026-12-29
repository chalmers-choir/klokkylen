import type { ApplicationRuntime } from "@chalmers-choir/runtime";
import { applicationStorage } from "@chalmers-choir/storage";

export function receiptStorage(runtime: ApplicationRuntime, env: NodeJS.ProcessEnv) {
  return applicationStorage("klokkylen", env, { runtime, local: "optional" });
}

export function receiptStatus(objects: ReturnType<typeof receiptStorage>) {
  return objects ? "✓ Receipt images" : "✗ Receipt images not configured";
}
