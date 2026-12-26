import { expect, test } from "bun:test";
import { readPort, readRelease } from "./runtime";
import { receiptStatus, receiptStorage } from "./stock-purchases/receipt-storage";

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

test("receipt storage accepts equivalent Garage origins only in their own environment", () => {
  const bindings = { development: "dev-s3", staging: "staging-s3", production: "s3" };
  const config = { S3_BUCKET: "klokkylen", S3_REGION: "garage", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "private" };
  for (const [ENVIRONMENT, host] of Object.entries(bindings)) {
    const origin = "https://" + host + ".chalmerssangkor.se";
    const env = { ...config, ENVIRONMENT, S3_ENDPOINT: origin };
    for (const suffix of ["", "/", ":443/"]) expect(receiptStorage({ ...env, S3_ENDPOINT: origin + suffix })).toBeDefined();
    const foreign = Object.values(bindings)
      .filter((name) => name !== host)
      .map((name) => "https://" + name + ".chalmerssangkor.se/");
    for (const S3_ENDPOINT of [...foreign, origin + ":8443", origin + "/other", origin + ".invalid"]) {
      expect(() => receiptStorage({ ...env, S3_ENDPOINT })).toThrow("S3_ENDPOINT");
    }
    for (const field of ["S3_BUCKET", "S3_REGION"]) {
      expect(() => receiptStorage({ ...env, [field]: "other" })).toThrow(new Error("Unexpected receipt storage binding: " + field));
    }
  }
});

test("only development can use the exact private Garage binding", () => {
  const endpoint = "http://csk-dev-garage:3900";
  const env = {
    ENVIRONMENT: "development",
    S3_ENDPOINT: endpoint,
    S3_BUCKET: "klokkylen",
    S3_REGION: "garage",
    S3_ACCESS_KEY_ID: "id",
    S3_SECRET_ACCESS_KEY: "private",
  };
  expect(receiptStorage(env)).toBeDefined();
  for (const ENVIRONMENT of ["staging", "production", "test", "preview", ""]) {
    expect(() => receiptStorage({ ...env, ENVIRONMENT })).toThrow("S3_ENDPOINT");
  }
  for (const S3_ENDPOINT of [
    endpoint + "/bucket",
    endpoint + "/../",
    endpoint + "?key=value",
    endpoint + "#fragment",
    "http://user:pass@csk-dev-garage:3900",
    "http://csk-dev-garage:3901",
    "http://csk-dev-garage.invalid:3900",
    "https://csk-dev-garage:3900",
  ]) {
    expect(() => receiptStorage({ ...env, S3_ENDPOINT })).toThrow("S3_ENDPOINT");
  }
  for (const field of ["S3_BUCKET", "S3_REGION"]) {
    expect(() => receiptStorage({ ...env, [field]: "other" })).toThrow("Unexpected receipt storage binding: " + field);
  }
});
