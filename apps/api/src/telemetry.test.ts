import { afterEach, expect, spyOn, test } from "bun:test";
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
  const hub: HubSignIn = {
    issuer: "https://hub.test",
    secure: true,
    cookieSecret: secret,
    begin: async () => {
      throw new Error(secret);
    },
    finish: async () => {
      throw new Error(secret);
    },
    fetchUserInfo: async () => ({}),
  };
  const app = createApp(undefined, {
    resolveViewer: async () => {
      throw new Error(secret);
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
  expect(error).toHaveBeenCalledWith("database-unconfigured");
  expect(error).toHaveBeenCalledWith("hub-start-failed");
  expect(error).toHaveBeenCalledWith("unexpected-error", { errorName: "Error" });
  expect(info).toHaveBeenCalledWith("request.completed", expect.objectContaining({ status: 503, route: "/api/health" }));
  expect(info).toHaveBeenCalledWith("request.completed", expect.objectContaining({ status: 303, route: "/api/auth/sign-in" }));
  expect(info).toHaveBeenCalledWith(
    "request.completed",
    expect.objectContaining({ status: 500, route: "/api/products/*", durationMs: expect.any(Number) }),
  );
  expect(JSON.stringify([...info.mock.calls, ...error.mock.calls])).not.toContain(secret);
  expect(await failed.text()).not.toContain(secret);
});
