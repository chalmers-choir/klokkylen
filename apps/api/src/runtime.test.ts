import { expect, test } from "bun:test";
import { readPort, readRelease } from "./runtime";
import { receiptStatus, receiptStorage } from "./storage";

test("reports the image's version and the deployment's environment", () => {
  expect(readRelease({ APP_VERSION: "1.2.3", ENVIRONMENT: "staging" })).toEqual({ version: "1.2.3", environment: "staging" });
  expect(readRelease({})).toEqual({ version: "dev" });
});

test("refuses configuration that is set but invalid", () => {
  for (const ENVIRONMENT of ["prod", "preview"]) expect(() => readRelease({ ENVIRONMENT })).toThrow("ENVIRONMENT must be one of");
  for (const PORT of ["0", "65536", "http", "1.5"]) expect(() => readPort({ PORT })).toThrow("PORT must be a port number");
  const s3 = { S3_BUCKET: "b", S3_REGION: "garage", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "private" };
  expect(() => receiptStorage({ ...s3, S3_ENDPOINT: "s3.example" })).toThrow("Invalid S3_ENDPOINT");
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
