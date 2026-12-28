import { applicationStorage, storage } from "@chalmers-choir/storage";

// Deployed apps use the shared binding. Local development can run without Garage.
export function receiptStorage(env: NodeJS.ProcessEnv) {
  if (
    env.NODE_ENV === "production" ||
    (env.ENVIRONMENT && !["development", "test"].includes(env.ENVIRONMENT)) ||
    env.S3_ENDPOINT?.startsWith("https:")
  )
    return applicationStorage("klokkylen", env);
  if (!env.S3_ENDPOINT && !env.S3_ACCESS_KEY_ID && !env.S3_SECRET_ACCESS_KEY) return undefined;
  const client = storage(env);
  if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(env.S3_ENDPOINT ?? "")) throw Error("Invalid S3_ENDPOINT");
  return client;
}

export function receiptStatus(env: NodeJS.ProcessEnv) {
  const missing = ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].filter((name) => !env[name]);
  return missing.length ? "✗ Receipt images missing " + missing.join(", ") : "✓ Receipt images";
}
