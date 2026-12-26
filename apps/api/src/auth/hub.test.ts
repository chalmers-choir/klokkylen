import { expect, spyOn, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { logoutEventName } from "@chalmers-choir/auth";
import { withLogContext } from "@chalmers-choir/logging";
import { createHubSignIn, hubStatus, readHubConfig } from "./hub";

const complete = {
  OIDC_ISSUER: "https://hub.example",
  OIDC_CLIENT_ID: "klokkylen",
  OIDC_CLIENT_SECRET: "hub-client-secret",
  APP_ORIGIN: "https://klokkylen.example",
  HUB_TOKEN_KEY: Buffer.alloc(32, 1).toString("base64"),
  COOKIE_SECRET: "a".repeat(32),
};

test("signs the sign-in cookie with its own key, not the Hub client secret", () => {
  expect(readHubConfig(complete)).toMatchObject({ clientSecret: "hub-client-secret", cookieSecret: "a".repeat(32) });
  expect(readHubConfig({})).toBeUndefined();
  expect(hubStatus(complete)).toBe("✓ Hub sign-in");
  expect(hubStatus({ ...complete, COOKIE_SECRET: "" })).toBe("✗ Hub sign-in missing COOKIE_SECRET");
  expect(() => readHubConfig({ OIDC_ISSUER: "http://hub.example" })).toThrow();
  const { COOKIE_SECRET: _, ...withoutKey } = complete;
  expect(readHubConfig(withoutKey)).toBeUndefined();
  expect(() => readHubConfig({ ...complete, COOKIE_SECRET: "short" })).toThrow("at least 32");
  const reused = "s".repeat(40);
  expect(() => readHubConfig({ ...complete, OIDC_CLIENT_SECRET: reused, COOKIE_SECRET: reused })).toThrow("separate random secret");
});

test("requires a separate 256-bit Hub token key", () => {
  const { HUB_TOKEN_KEY: key, ...withoutKey } = complete;
  expect(readHubConfig(withoutKey)).toBeUndefined();
  expect(() => readHubConfig({ ...complete, HUB_TOKEN_KEY: "short" })).toThrow("HUB_TOKEN_KEY");
  expect(() => readHubConfig({ ...complete, COOKIE_SECRET: key })).toThrow("HUB_TOKEN_KEY");
});

test("calls Hub with the current request ID", async () => {
  const settings = readHubConfig(complete)!;
  const sent: (string | null)[] = [];
  const hub = spyOn(globalThis, "fetch").mockImplementation((async (_url: string, init?: RequestInit) => {
    sent.push(new Headers(init?.headers).get("x-request-id"));
    return Response.json({ issuer: settings.expectedIssuer, authorization_endpoint: "https://hub.example/authorize" });
  }) as typeof fetch);
  try {
    await withLogContext({ requestId: "r1" }, () => createHubSignIn(settings).begin());
  } finally {
    hub.mockRestore();
  }
  expect(sent).toEqual(["r1"]);
});

test("verifies logout tokens with Hub discovery and JWKS, binding the audience and issuer", async () => {
  const settings = readHubConfig(complete)!;
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-hub-key", alg: "ES256" };
  const requests: string[] = [];
  const network = spyOn(globalThis, "fetch").mockImplementation((async (raw: string | URL) => {
    const url = new URL(raw);
    requests.push(url.pathname);
    if (url.pathname.includes(".well-known"))
      return Response.json({
        issuer: settings.expectedIssuer,
        authorization_endpoint: "https://hub.example/authorize",
        jwks_uri: "https://hub.example/jwks",
        id_token_signing_alg_values_supported: ["ES256"],
      });
    if (url.pathname === "/jwks") return Response.json({ keys: [jwk] });
    throw new Error("unexpected endpoint");
  }) as typeof fetch);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const token = (aud: string) => {
    const unsigned =
      encode({ alg: "ES256", kid: jwk.kid }) +
      "." +
      encode({
        iss: settings.expectedIssuer,
        aud,
        sub: "member",
        sid: "hub-session",
        iat: now,
        jti: "event",
        events: { [logoutEventName]: {} },
      });
    return unsigned + "." + sign("sha256", Buffer.from(unsigned), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  };
  try {
    const hub = createHubSignIn(settings);
    expect(await hub.verifyLogout(token(settings.clientId))).toEqual({
      issuer: settings.expectedIssuer,
      subject: "member",
      sid: "hub-session",
      jti: "event",
      issuedAt: now * 1000,
    });
    await expect(hub.verifyLogout(token("other-client"))).rejects.toThrow();
    await expect(hub.verifyLogout(token(settings.clientId).slice(0, -2) + "aa")).rejects.toThrow();
    expect(requests).toEqual(["/.well-known/openid-configuration", "/jwks"]);
  } finally {
    network.mockRestore();
  }
});
