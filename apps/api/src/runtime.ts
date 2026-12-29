import { applicationRuntime, type RuntimeOptions } from "@chalmers-choir/runtime";
import type { Environment } from "@klokkylen/contracts/public-wire";

export type Release = { version: string; environment?: Environment };
export const defaultPort = 3000;

export function readRuntime(env: NodeJS.ProcessEnv, options: Pick<RuntimeOptions, "disposable"> = {}) {
  const runtime = applicationRuntime("klokkylen", env, options);
  const release: Release = {
    version: runtime.public.version,
    ...(env.ENVIRONMENT && { environment: runtime.public.environment }),
  };
  return { runtime, release };
}
