import { expect, test } from "bun:test";
import { readPort, readRelease } from "./runtime";
import { receiptStatus, receiptStorage } from "./stock-purchases/receipt-storage";
import { observeWork, reportError } from "./telemetry";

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

test("reports errors from scheduled work, without their messages", async () => {
  const events: unknown[] = [];
  await observeWork(
    (event) => events.push(event),
    () => Promise.reject(new TypeError("private")).catch(reportError),
  );
  expect(events).toEqual([{ event: "unexpected-error", requestId: expect.any(String), errorName: "TypeError" }]);
});
