import { expect, spyOn, test } from "bun:test";
import { createAuthCookies } from "@chalmers-choir/auth";
import { withLogContext } from "@chalmers-choir/logging";
import { configureHub } from "./hub";
import { sessionLifetimeMs } from "./sessions";

const complete = {
  NODE_ENV: "test",
  OIDC_ISSUER: "https://hub.example",
  OIDC_CLIENT_ID: "klokkylen",
  OIDC_CLIENT_SECRET: "hub-client-secret",
  APP_ORIGIN: "http://127.0.0.1:5175",
  HUB_TOKEN_KEY: Buffer.alloc(32, 1).toString("base64"),
  COOKIE_SECRET: "a".repeat(32),
};

test("signs the sign-in cookie with its own key, not the Hub client secret", () => {
  const { hub, status } = configureHub(complete);
  expect(hub?.cookies.name("login")).toBe("klokkylen_login");
  expect(status).toBe("✓ Hub sign-in");
  expect(configureHub({ NODE_ENV: "development" })).toMatchObject({ hub: undefined, status: "✗ Hub sign-in disabled" });
  expect(() => configureHub({ ...complete, COOKIE_SECRET: "" })).toThrow("COOKIE_SECRET");
  expect(() => configureHub({ ...complete, OIDC_ISSUER: "http://hub.example" })).toThrow("OIDC_ISSUER");
  expect(() => configureHub({ ...complete, COOKIE_SECRET: "short" })).toThrow("at least 32");
  const reused = "s".repeat(40);
  expect(() => configureHub({ ...complete, OIDC_CLIENT_SECRET: reused, COOKIE_SECRET: reused })).toThrow("separate random secret");
});

test("requires a separate 256-bit Hub token key", () => {
  const { HUB_TOKEN_KEY: key, ...withoutKey } = complete;
  expect(configureHub(withoutKey)).toMatchObject({ hub: undefined, tokenKey: undefined, status: "✗ Hub sign-in missing HUB_TOKEN_KEY" });
  expect(() => configureHub({ ...complete, HUB_TOKEN_KEY: "short" })).toThrow("HUB_TOKEN_KEY");
  expect(() => configureHub({ ...complete, COOKIE_SECRET: key })).toThrow("HUB_TOKEN_KEY");
  expect(() => configureHub({ ...complete, OIDC_CLIENT_SECRET: key })).toThrow("HUB_TOKEN_KEY");
  expect(() =>
    configureHub({ ...complete, COOKIE_SECRET: "a".repeat(32), HUB_TOKEN_KEY: Buffer.from("a".repeat(32)).toString("base64") }),
  ).toThrow("HUB_TOKEN_KEY");
  expect(configureHub({ NODE_ENV: "development", HUB_TOKEN_KEY: key }).hub).toBeUndefined();
  expect(() => configureHub({ NODE_ENV: "development", HUB_TOKEN_KEY: "short" })).toThrow("HUB_TOKEN_KEY");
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
      ENVIRONMENT,
      APP_ORIGIN: "https://" + prefix + "klokkylen.chalmerssangkor.se",
      OIDC_ISSUER: "https://" + prefix + "portal.chalmerssangkor.se/api/auth",
    };
    const { hub } = configureHub(env);
    expect(hub?.issuer).toBe(env.OIDC_ISSUER);
    expect(hub?.cookies.name("session")).toBe("__Host-klokkylen_session");
    expect(hub?.secure).toBe(true);
    expect(() => configureHub({ ...env, APP_ORIGIN: complete.APP_ORIGIN })).toThrow("APP_ORIGIN");
    expect(() => configureHub({ ...env, OIDC_ISSUER: complete.OIDC_ISSUER })).toThrow("OIDC_ISSUER");
  }
});

test("preserves cookie signing compatibility and uses the four-hour session limit", () => {
  const cookies = configureHub(complete).hub!.cookies;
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
  const { hub } = configureHub(complete);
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
  const { hub } = configureHub(complete, async (digest) => {
    digests.push(digest);
    return false;
  });
  const transaction = { verifier: "a".repeat(43), state: "b".repeat(43), nonce: "c".repeat(43), startedAt: Date.now() };
  await expect(hub!.finish("?state=" + transaction.state + "&code=once", transaction)).rejects.toThrow("already consumed");
  expect(digests).toHaveLength(1);
  expect(digests[0]).toMatch(/^[a-f0-9]{64}$/);
});
