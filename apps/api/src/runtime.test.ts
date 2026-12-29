import { expect, test } from "bun:test";
import { localSignInEnabled } from "./auth";
import { defaultPort, readRuntime } from "./runtime";
import { receiptStatus, receiptStorage } from "./storage";

test("preserves local health metadata and the default API port", () => {
  const { runtime, release } = readRuntime({ NODE_ENV: "development" });
  expect(runtime).toMatchObject({ mode: "local", environment: "development", version: "dev" });
  expect(runtime.origin).toBeUndefined();
  expect(runtime.port ?? defaultPort).toBe(3000);
  expect(release).toEqual({ version: "dev" });
  expect(readRuntime({ NODE_ENV: "test" }).release).toEqual({ version: "dev" });
  expect(readRuntime({ NODE_ENV: "test", ENVIRONMENT: "test" }).release).toEqual({ version: "dev", environment: "test" });
  const local = readRuntime({
    NODE_ENV: "development",
    ENVIRONMENT: "development",
    APP_ORIGIN: "http://127.0.0.1:5175",
    PORT: "3103",
    APP_VERSION: "1.2.3",
  });
  expect(local.runtime).toMatchObject({ mode: "local", origin: "http://127.0.0.1:5175", port: 3103 });
  expect(local.release).toEqual({ version: "1.2.3", environment: "development" });
});

test("validates shared DEV, staging and production without granting local sign-in", () => {
  for (const [ENVIRONMENT, prefix] of [
    ["development", "dev-"],
    ["staging", "staging-"],
    ["production", ""],
  ] as const) {
    const env = {
      NODE_ENV: "production",
      ENVIRONMENT,
      APP_ORIGIN: `https://${prefix}klokkylen.chalmerssangkor.se`,
      APP_VERSION: "1.2.3",
      KLOKKYLEN_LOCAL_SIGN_IN: "true",
      DATABASE_URL: "postgres://klokkylen:development-only@127.0.0.1:5547/klokkylen",
    };
    const { runtime, release } = readRuntime(env);
    expect(runtime).toMatchObject({ mode: "deployed", origin: env.APP_ORIGIN });
    expect(release).toEqual({ version: "1.2.3", environment: ENVIRONMENT });
    expect(readRuntime(env, { disposable: true }).runtime.mode).toBe("deployed");
    expect(localSignInEnabled(env)).toBe(false);
  }
});

test("only an explicitly disposable fixture can use a production framework on loopback", () => {
  const env = { NODE_ENV: "production", ENVIRONMENT: "development", APP_ORIGIN: "http://127.0.0.1:5175" };
  expect(() => readRuntime(env)).toThrow("APP_ORIGIN");
  expect(readRuntime(env, { disposable: true }).runtime.mode).toBe("test");
  expect(() => readRuntime({ ...env, ENVIRONMENT: "production" }, { disposable: true })).toThrow("APP_ORIGIN");
  expect(localSignInEnabled({ ...env, KLOKKYLEN_LOCAL_SIGN_IN: "true" })).toBe(false);
});

test("refuses invalid runtime configuration without allowing hosted origins in local or test mode", () => {
  const env = {
    NODE_ENV: "production",
    ENVIRONMENT: "staging",
    APP_ORIGIN: "https://staging-klokkylen.chalmerssangkor.se",
    APP_VERSION: "1.2.3",
  };
  for (const NODE_ENV of [undefined, "unknown"]) expect(() => readRuntime({ ...env, NODE_ENV })).toThrow("NODE_ENV");
  for (const ENVIRONMENT of [undefined, "prod", "preview", "test"])
    expect(() => readRuntime({ ...env, ENVIRONMENT })).toThrow("ENVIRONMENT");
  for (const APP_ORIGIN of [undefined, "https://klokkylen.chalmerssangkor.se", "http://127.0.0.1:5175"])
    expect(() => readRuntime({ ...env, APP_ORIGIN })).toThrow("APP_ORIGIN");
  for (const APP_VERSION of [undefined, " ", " 1.2.3"]) expect(() => readRuntime({ ...env, APP_VERSION })).toThrow("APP_VERSION");
  for (const PORT of ["0", "65536", "http", "1.5", "3e3", " 3000"]) expect(() => readRuntime({ ...env, PORT })).toThrow("PORT");
  for (const NODE_ENV of ["development", "test"])
    expect(() => readRuntime({ ...env, NODE_ENV, ENVIRONMENT: "development" })).toThrow("APP_ORIGIN");
  const s3 = { S3_BUCKET: "b", S3_REGION: "garage", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "private" };
  expect(() => receiptStorage({ ...s3, S3_ENDPOINT: "s3.example" })).toThrow("Invalid S3_ENDPOINT");
});

test("the deployed API fails before opening the database for invalid settings", () => {
  const result = Bun.spawnSync([process.execPath, "main.ts"], {
    cwd: import.meta.dir,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      ENVIRONMENT: "staging",
      APP_VERSION: "fixture",
      APP_ORIGIN: "https://klokkylen.chalmerssangkor.se",
      DATABASE_URL: "",
    },
  });
  const output = result.stdout.toString() + result.stderr.toString();
  expect(result.exitCode).not.toBe(0);
  expect(output).toContain("Unexpected APP_ORIGIN");
  expect(output).not.toContain("DATABASE_URL is required");
});

test("storage is optional locally and scoped by deployment", () => {
  const disabled = receiptStorage({ ENVIRONMENT: "development", S3_ENDPOINT: "", S3_BUCKET: "", S3_REGION: "" });
  expect(disabled).toBeUndefined();
  expect(receiptStatus(disabled)).toBe("✗ Receipt images not configured");
  expect(() => receiptStorage({ ENVIRONMENT: "development", S3_BUCKET: "klokkylen-local" })).toThrow("S3_ENDPOINT");
  expect(() => receiptStorage({ NODE_ENV: "production", ENVIRONMENT: "development" })).toThrow("S3_ENDPOINT");
  expect(() => receiptStorage({ ENVIRONMENT: "production" })).toThrow("S3_ENDPOINT");
  const env = {
    ENVIRONMENT: "staging",
    S3_ENDPOINT: "https://staging-s3.chalmerssangkor.se",
    S3_BUCKET: "klokkylen",
    S3_REGION: "garage",
    S3_ACCESS_KEY_ID: "test",
    S3_SECRET_ACCESS_KEY: "test",
  };
  expect(receiptStorage(env)).toBeDefined();
  expect(receiptStatus(receiptStorage(env))).toBe("✓ Receipt images");
  const local = { ...env, ENVIRONMENT: "development", S3_ENDPOINT: "http://127.0.0.1:3900", S3_BUCKET: "klokkylen-local" };
  expect(receiptStorage(local)).toBeDefined();
  expect(() => receiptStorage({ ...local, S3_BUCKET: "klokkylen" })).toThrow("S3_BUCKET");
  expect(() => receiptStorage({ ...local, S3_ENDPOINT: "http://remote.example:3900" })).toThrow("S3_ENDPOINT");
  expect(() => receiptStorage({ ...local, APP_ORIGIN: "https://dev-klokkylen.chalmerssangkor.se" })).toThrow("S3_ENDPOINT");
  expect(() => receiptStorage({ ...env, S3_BUCKET: "other" })).toThrow("S3_BUCKET");
  expect(() => receiptStorage({ ...env, ENVIRONMENT: "production" })).toThrow("S3_ENDPOINT");
});
