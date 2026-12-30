import { expect, spyOn, test } from "bun:test";
import { createAuthCookies } from "@chalmers-choir/auth";
import { withLogContext } from "@chalmers-choir/logging";
import { readRuntime } from "../runtime";
import { configureHub } from "./hub";
import { sessionLifetimeMs } from "./sessions";

function hubFor(env: NodeJS.ProcessEnv, consumeLogin?: Parameters<typeof configureHub>[2]) {
  return configureHub(readRuntime(env).runtime, env, consumeLogin);
}

const complete = {
  NODE_ENV: "test",
  HUB_ISSUER: "https://hub.example",
  OIDC_CLIENT_ID: "klokkylen",
  OIDC_CLIENT_SECRET: "hub-client-secret",
  APP_ORIGIN: "http://127.0.0.1:5175",
  COOKIE_SECRET: "a".repeat(32),
};

test("signs the sign-in cookie with its own key, not the Hub client secret", () => {
  const { hub, status } = hubFor(complete);
  expect(hub?.cookies.name("login")).toBe("klokkylen_login");
  expect(status).toBe("✓ Hub sign-in");
  expect(hubFor({ NODE_ENV: "development" })).toMatchObject({ hub: undefined, status: "✗ Hub sign-in disabled" });
  expect(() => hubFor({ ...complete, COOKIE_SECRET: "" })).toThrow("COOKIE_SECRET");
  expect(() => hubFor({ ...complete, HUB_ISSUER: "http://hub.example" })).toThrow("HUB_ISSUER");
  expect(() => hubFor({ ...complete, COOKIE_SECRET: "short" })).toThrow("at least 32");
  const reused = "s".repeat(40);
  expect(() => hubFor({ ...complete, OIDC_CLIENT_SECRET: reused, COOKIE_SECRET: reused })).toThrow("separate random secret");
});

test("uses the deployment's matching Hub issuer and app origin, never loopback in production", () => {
  for (const [ENVIRONMENT, prefix] of [
    ["development", "dev-"],
    ["staging", "staging-"],
    ["production", ""],
  ] as const) {
    const env = {
      ...complete,
      NODE_ENV: "production",
      APP_VERSION: "1.0.0",
      ENVIRONMENT,
      APP_ORIGIN: "https://" + prefix + "klokkylen.chalmerssangkor.se",
      HUB_ISSUER: "",
    };
    const { hub } = hubFor(env);
    const expectedIssuer = "https://" + prefix + "portal.chalmerssangkor.se/api/auth";
    expect(hub?.issuer).toBe(expectedIssuer);
    expect(hubFor({ ...env, OIDC_ISSUER: expectedIssuer }).hub?.issuer).toBe(expectedIssuer);
    expect(hubFor({ ...env, OIDC_CLIENT_ID: "", OIDC_CLIENT_SECRET: "" }).hub).toBeUndefined();
    expect(hub?.cookies.name("session")).toBe("__Host-klokkylen_session");
    expect(hub?.secure).toBe(true);
    expect(() => hubFor({ ...env, APP_ORIGIN: complete.APP_ORIGIN })).toThrow("APP_ORIGIN");
    expect(() => hubFor({ ...env, HUB_ISSUER: complete.HUB_ISSUER })).toThrow("HUB_ISSUER");
  }
});

test("preserves cookie signing compatibility and preserves the app session limit", () => {
  const cookies = hubFor(complete).hub!.cookies;
  expect(cookies.sessionLifetimeMs).toBe(sessionLifetimeMs);
  const oldCookies = createAuthCookies({
    origin: new URL(complete.APP_ORIGIN),
    cookieSecret: complete.COOKIE_SECRET,
    repository: "klokkylen",
  });
  const token = "test-session";
  const isString = (value: unknown): value is string => typeof value === "string";
  const issued = Date.now() - sessionLifetimeMs + 60_000;
  expect(cookies.open("session", oldCookies.seal("session", token, issued), isString)?.data).toBe(token);
  const expired = Date.now() - sessionLifetimeMs - 60_000;
  expect(cookies.open("session", oldCookies.seal("session", token, expired), isString)).toBeUndefined();
});

test("calls Hub with the current request ID", async () => {
  const { hub } = hubFor(complete);
  const sent: (string | null)[] = [];
  const fetch = spyOn(globalThis, "fetch").mockImplementation((async (_url: string, init?: RequestInit) => {
    sent.push(new Headers(init?.headers).get("x-request-id"));
    return Response.json({ issuer: hub!.issuer, authorization_endpoint: "https://hub.example/authorize" });
  }) as typeof globalThis.fetch);
  try {
    await withLogContext({ requestId: "r1" }, () => hub!.begin());
  } finally {
    fetch.mockRestore();
  }
  expect(sent).toEqual(["r1"]);
});

test("refuses a previously consumed login transaction before contacting Hub", async () => {
  const digests: string[] = [];
  const { hub } = hubFor(complete, async (digest) => {
    digests.push(digest);
    return false;
  });
  const transaction = { verifier: "a".repeat(43), state: "b".repeat(43), nonce: "c".repeat(43), startedAt: Date.now() };
  await expect(hub!.finish("?state=" + transaction.state + "&code=once", transaction)).rejects.toThrow("already consumed");
  expect(digests).toHaveLength(1);
  expect(digests[0]).toMatch(/^[a-f0-9]{64}$/);
});
