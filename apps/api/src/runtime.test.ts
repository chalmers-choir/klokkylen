import { expect, test } from "bun:test";
import { localSignInEnabled } from "./auth";
import { configureHub } from "./auth/hub";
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
  const s3 = { NODE_ENV: "test", S3_BUCKET: "b", S3_REGION: "garage", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "private" };
  expect(() => receiptStorage(readRuntime(s3).runtime, { ...s3, S3_ENDPOINT: "s3.example" })).toThrow("Invalid S3_ENDPOINT");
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
  expect(output).toContain("app.crashed");
  expect(output).toContain("Unexpected APP_ORIGIN");
  expect(output).not.toContain("DATABASE_URL is required");
});

test("storage is optional locally and scoped by deployment", () => {
  const settings = { NODE_ENV: "development", S3_ENDPOINT: "", S3_BUCKET: "", S3_REGION: "" };
  const localRuntime = readRuntime(settings).runtime;
  const disabled = receiptStorage(localRuntime, settings);
  expect(disabled).toBeUndefined();
  expect(receiptStatus(disabled)).toBe("✗ Receipt images not configured");
  expect(() => receiptStorage(localRuntime, { ...settings, S3_BUCKET: "klokkylen-local" })).toThrow("S3_ENDPOINT");

  const credentials = { S3_REGION: "garage", S3_ACCESS_KEY_ID: "test", S3_SECRET_ACCESS_KEY: "test" };
  const local = { ...credentials, NODE_ENV: "development", S3_ENDPOINT: "http://127.0.0.1:3900", S3_BUCKET: "klokkylen-local" };
  expect(receiptStorage(localRuntime, local)).toBeDefined();
  expect(() => receiptStorage(localRuntime, { ...local, S3_BUCKET: "klokkylen" })).toThrow("S3_BUCKET");
  expect(() => receiptStorage(localRuntime, { ...local, S3_ENDPOINT: "http://remote.example:3900" })).toThrow("S3_ENDPOINT");

  for (const [ENVIRONMENT, prefix] of [
    ["development", "dev-"],
    ["staging", "staging-"],
    ["production", ""],
  ]) {
    const env = {
      ...credentials,
      NODE_ENV: "production",
      ENVIRONMENT,
      APP_ORIGIN: `https://${prefix}klokkylen.chalmerssangkor.se`,
      APP_VERSION: "1.0.0",
      S3_ENDPOINT: `https://${prefix}s3.chalmerssangkor.se`,
      S3_BUCKET: "klokkylen",
    };
    const { runtime } = readRuntime(env);
    expect(receiptStatus(receiptStorage(runtime, env))).toBe("✓ Receipt images");
    expect(() => receiptStorage(runtime, { ...env, S3_BUCKET: "other" })).toThrow("S3_BUCKET");
    expect(() => receiptStorage(runtime, { ...env, S3_ENDPOINT: local.S3_ENDPOINT })).toThrow("S3_ENDPOINT");
    expect(() => receiptStorage(runtime, { ...env, S3_ENDPOINT: "" })).toThrow("S3_ENDPOINT");
  }
});

test("production-image fixture uses isolated storage but never enables fake sign-in", () => {
  const env = {
    NODE_ENV: "production",
    ENVIRONMENT: "test",
    APP_ORIGIN: "http://127.0.0.1:5175",
    S3_ENDPOINT: "http://garage:3900",
    S3_BUCKET: "fixture-klokkylen",
    S3_REGION: "garage",
    S3_ACCESS_KEY_ID: "test",
    S3_SECRET_ACCESS_KEY: "test",
    KLOKKYLEN_LOCAL_SIGN_IN: "true",
  };
  const { runtime } = readRuntime(env, { disposable: true });
  expect(receiptStorage(runtime, env)).toBeDefined();
  expect(() => receiptStorage(runtime, { ...env, S3_BUCKET: "klokkylen" })).toThrow("S3_BUCKET");
  expect(() => receiptStorage(runtime, { ...env, S3_ENDPOINT: "https://s3.chalmerssangkor.se" })).toThrow("S3_ENDPOINT");
  expect(localSignInEnabled(env)).toBe(false);
  expect(() => configureHub(runtime, env)).toThrow("explicit opt-in");
});

test("normal logs use validated metadata after bootstrap", () => {
  const result = Bun.spawnSync(
    [
      process.execPath,
      "-e",
      `
    import { configureLog, log } from "./log";
    import { readRuntime } from "./runtime";
    log.info("before");
    configureLog(readRuntime({ NODE_ENV: "test", APP_VERSION: "fixture" }).runtime.public);
    log.info("after");
  `,
    ],
    {
      cwd: import.meta.dir,
      env: { ENVIRONMENT: "production", APP_VERSION: "bootstrap", LOG_LEVEL: "info" },
    },
  );
  expect(result.exitCode).toBe(0);
  const [before, after] = result.stdout
    .toString()
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(before).toMatchObject({ service: "klokkylen", environment: "production", version: "bootstrap", msg: "before" });
  expect(after).toMatchObject({ service: "klokkylen", environment: "test", version: "fixture", msg: "after" });
});
