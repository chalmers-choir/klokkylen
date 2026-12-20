import { expect, test } from "bun:test";
import { hubStatus, readHubConfig } from "./hub";

const complete = {
  KLOKKYLEN_HUB_ISSUER: "https://hub.example",
  KLOKKYLEN_HUB_CLIENT_ID: "klokkylen",
  KLOKKYLEN_HUB_CLIENT_SECRET: "hub-client-secret",
  KLOKKYLEN_ORIGIN: "https://klokkylen.example",
  KLOKKYLEN_HUB_TOKEN_KEY: Buffer.alloc(32, 1).toString("base64"),
  KLOKKYLEN_COOKIE_SECRET: "a".repeat(32),
};

test("signs the sign-in cookie with its own key, not the Hub client secret", () => {
  expect(readHubConfig(complete)).toMatchObject({ clientSecret: "hub-client-secret", cookieSecret: "a".repeat(32) });
  expect(readHubConfig({})).toBeUndefined();
  expect(hubStatus(complete)).toBe("✓ Hub sign-in");
  expect(hubStatus({ ...complete, KLOKKYLEN_COOKIE_SECRET: "" })).toBe("✗ Hub sign-in missing KLOKKYLEN_COOKIE_SECRET");
  expect(() => readHubConfig({ KLOKKYLEN_HUB_ISSUER: "http://hub.example" })).toThrow();
  const { KLOKKYLEN_COOKIE_SECRET: _, ...withoutKey } = complete;
  expect(readHubConfig(withoutKey)).toBeUndefined();
  expect(() => readHubConfig({ ...complete, KLOKKYLEN_COOKIE_SECRET: "short" })).toThrow("at least 32");
  const reused = "s".repeat(40);
  expect(() => readHubConfig({ ...complete, KLOKKYLEN_HUB_CLIENT_SECRET: reused, KLOKKYLEN_COOKIE_SECRET: reused })).toThrow(
    "not the Hub client secret",
  );
});

test("requires a separate 256-bit Hub token key", () => {
  const { KLOKKYLEN_HUB_TOKEN_KEY: key, ...withoutKey } = complete;
  expect(readHubConfig(withoutKey)).toBeUndefined();
  expect(() => readHubConfig({ ...complete, KLOKKYLEN_HUB_TOKEN_KEY: "short" })).toThrow("KLOKKYLEN_HUB_TOKEN_KEY");
  expect(() => readHubConfig({ ...complete, KLOKKYLEN_COOKIE_SECRET: key })).toThrow("KLOKKYLEN_HUB_TOKEN_KEY");
});
