import { applicationStorage } from "@chalmers-choir/storage";

export function receiptStorage(env: NodeJS.ProcessEnv) {
  return applicationStorage("klokkylen", env, { local: "optional" });
}

export function receiptStatus(objects: ReturnType<typeof receiptStorage>) {
  return objects ? "✓ Receipt images" : "✗ Receipt images not configured";
}
