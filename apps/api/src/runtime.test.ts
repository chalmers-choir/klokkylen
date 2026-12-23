import { expect, spyOn, test } from "bun:test";
import { log } from "./log";
import { readPort, readRelease } from "./runtime";
import { receiptStatus, receiptStorage } from "./stock-purchases/receipt-storage";
import { reportError } from "./telemetry";

test("reports the image's version and the deployment's environment", () => {
  expect(readRelease({ APP_VERSION: "1.2.3", ENVIRONMENT: "staging" })).toEqual({ version: "1.2.3", environment: "staging" });
  expect(readRelease({})).toEqual({ version: "dev" });
});

test("refuses configuration that is set but invalid", () => {
  expect(() => readRelease({ ENVIRONMENT: "prod" })).toThrow("ENVIRONMENT must be one of");
  for (const API_PORT of ["0", "65536", "http", "1.5"]) expect(() => readPort({ API_PORT })).toThrow("API_PORT must be a port number");
  const s3 = { S3_BUCKET: "b", S3_REGION: "garage", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "private" };
  expect(() => receiptStorage({ ...s3, S3_ENDPOINT: "s3.example" })).toThrow("Invalid S3_ENDPOINT");
  expect(receiptStatus(s3)).toBe("✗ Receipt images missing S3_ENDPOINT");
});

test("reports errors without their messages", () => {
  const error = spyOn(log, "error").mockImplementation(() => {});
  try {
    reportError(new Error("wrapper", { cause: Object.assign(new TypeError("private"), { code: "22P02" }) }));
    expect(error.mock.calls).toEqual([["unexpected-error", { errorName: "TypeError", sqlState: "22P02" }]]);
  } finally {
    error.mockRestore();
  }
});
