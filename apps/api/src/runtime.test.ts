import { expect, test } from "bun:test";
import { readPort, readRelease } from "./runtime";
import { receiptStatus, receiptStorage } from "./storage";

test("reports the image's version and the deployment's environment", () => {
  expect(readRelease({ APP_VERSION: "1.2.3", ENVIRONMENT: "staging" })).toEqual({ version: "1.2.3", environment: "staging" });
  expect(readRelease({})).toEqual({ version: "dev" });
});

test("refuses configuration that is set but invalid", () => {
  expect(() => readRelease({ ENVIRONMENT: "prod" })).toThrow("ENVIRONMENT must be one of");
  for (const PORT of ["0", "65536", "http", "1.5"]) expect(() => readPort({ PORT })).toThrow("PORT must be a port number");
  const s3 = { S3_BUCKET: "b", S3_REGION: "garage", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "private" };
  expect(() => receiptStorage({ ...s3, S3_ENDPOINT: "s3.example" })).toThrow("Invalid S3_ENDPOINT");
  expect(receiptStatus(s3)).toBe("✗ Receipt images missing S3_ENDPOINT");
});

test("storage is optional locally and scoped by deployment", () => {
  expect(receiptStorage({ ENVIRONMENT: "development", S3_ENDPOINT: "", S3_BUCKET: "klokkylen", S3_REGION: "garage" })).toBeUndefined();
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
  expect(() => receiptStorage({ ...env, S3_BUCKET: "other" })).toThrow("S3_BUCKET");
  expect(() => receiptStorage({ ...env, ENVIRONMENT: "production" })).toThrow("S3_ENDPOINT");
});
