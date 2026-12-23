import type { Environment } from "@klokkylen/contracts/public-wire";
import { environments } from "@klokkylen/contracts/public-wire";

export type Release = { version: string; environment?: Environment };

/** What is running and where: the image sets `APP_VERSION` and the deployment sets `ENVIRONMENT`. */
export function readRelease(env: NodeJS.ProcessEnv): Release {
  const environment = environments.find((name) => name === env.ENVIRONMENT);
  if (env.ENVIRONMENT && !environment) throw new Error(`ENVIRONMENT must be one of ${environments.join(", ")}`);
  return { version: env.APP_VERSION || "dev", ...(environment && { environment }) };
}

export function readPort(env: NodeJS.ProcessEnv) {
  const port = Number(env.API_PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("API_PORT must be a port number");
  return port;
}
