import { afterEach, expect, spyOn, test } from "bun:test";
import { createAuthCookies } from "@chalmers-choir/auth";
import { createApp } from "./app";
import type { HubSignIn } from "./auth/hub";
import { authRoutes } from "./auth/routes";
import type { Sessions } from "./auth/sessions";
import { log } from "./log";

const info = spyOn(log, "info").mockImplementation(() => {});
const error = spyOn(log, "error").mockImplementation(() => {});
afterEach(() => {
  info.mockRestore();
  error.mockRestore();
});

test("logs request, database, and Hub outcomes without request data", async () => {
  const secret = "sensitive-example";
  const failure = new Error("Hub does not answer");
  const hub: HubSignIn = {
    issuer: "https://hub.test",
    secure: true,
    cookies: createAuthCookies({ origin: new URL("https://app.invalid"), repository: "klokkylen", cookieSecret: secret.repeat(3) }),
    verifyLogout: async () => {
      throw failure;
    },
    begin: async () => {
      throw failure;
    },
    finish: async () => {
      throw failure;
    },
    fetchUserInfo: async () => ({}),
  };
  const app = createApp(undefined, {
    resolveViewer: async () => {
      throw failure;
    },
    authRoutes: authRoutes({ hub, sessions: {} as Sessions, localSignIn: false }),
  });

  const [health, signIn, failed] = await Promise.all([
    app.request(`/api/health?token=${secret}`),
    app.request(`/api/auth/sign-in?token=${secret}`, { headers: { "X-Request-ID": `${secret} ` + "!" } }),
    app.request(`/api/products/${secret}`, { method: "PUT", body: secret }),
  ]);
  const ids = [health, signIn, failed].map((response) => response.headers.get("X-Request-ID"));
  expect(ids.every(Boolean)).toBe(true);
  expect(new Set(ids).size).toBe(3);
  expect(error).toHaveBeenCalledWith("health.failed", { reason: "database_not_configured" });
  expect(error).toHaveBeenCalledWith("auth.sign_in_failed", { method: "hub", reason: "start_failed" });
  expect(error).toHaveBeenCalledWith("request.failed", { err: failure });
  expect(info).toHaveBeenCalledWith("request.completed", expect.objectContaining({ status: 503, route: "/api/health" }));
  expect(info).toHaveBeenCalledWith("request.completed", expect.objectContaining({ status: 303, route: "/api/auth/sign-in" }));
  expect(info).toHaveBeenCalledWith(
    "request.completed",
    expect.objectContaining({ status: 500, route: "/api/products/*", durationMs: expect.any(Number) }),
  );
  expect(JSON.stringify([...info.mock.calls, ...error.mock.calls])).not.toContain(secret);
  expect(await failed.text()).not.toContain(secret);
});
