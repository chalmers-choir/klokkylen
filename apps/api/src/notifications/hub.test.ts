import { expect, test } from "bun:test";
import { applicationRuntime } from "@chalmers-choir/runtime";
import { createNotificationHub } from "./hub";

const hubOrigin = "https://staging-portal.chalmerssangkor.se";
const issuer = hubOrigin + "/api/auth";
const credentials = { API_CLIENT_ID: "fixture-service", API_CLIENT_SECRET: "fixture-secret" };
const runtime = applicationRuntime("klokkylen", {
  NODE_ENV: "production",
  ENVIRONMENT: "staging",
  APP_ORIGIN: "https://staging-klokkylen.chalmerssangkor.se",
  APP_VERSION: "1.2.3",
});

/** CSK Hub with tokens named after their scope, so a request shows which scope it was made with. */
function hubAnswering(answer: () => Response) {
  const requests: { method: string; path: string; scope: string; body?: unknown }[] = [];
  const hub = createNotificationHub(runtime, credentials, async (input, init) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/.well-known/openid-configuration"))
      return Response.json({ issuer, token_endpoint: issuer + "/oauth2/token", jwks_uri: issuer + "/jwks" });
    if (url.pathname.endsWith("/oauth2/token")) {
      const scope = new URLSearchParams(await new Response(init.body).text()).get("scope");
      return Response.json({ access_token: scope, token_type: "Bearer", expires_in: 300, scope });
    }
    requests.push({
      method: init.method ?? "GET",
      path: url.href.slice(hubOrigin.length),
      scope: new Headers(init.headers).get("authorization")!.replace("Bearer ", ""),
      ...(init.body && { body: JSON.parse(String(init.body)) }),
    });
    return answer();
  })!;
  return { hub, requests };
}

const manage = "api:csk-hub.notifications.klokkylen.manage";

test("needs a deployed Service Client", () => {
  expect(createNotificationHub(runtime, {})).toBeUndefined();
  expect(createNotificationHub(applicationRuntime("klokkylen", { NODE_ENV: "development" }), credentials)).toBeUndefined();
});

test("finds the current admins", async () => {
  const { hub, requests } = hubAnswering(() =>
    Response.json({
      items: [
        { userId: "admin", roles: ["klokkyl_admin"] },
        { userId: "other", roles: ["future_role"] },
      ],
    }),
  );
  expect(await hub.adminIds()).toEqual(["admin"]);
  expect(requests).toEqual([{ method: "GET", path: "/api/v1/access?app=klokkylen", scope: "api:csk-hub.access.read" }]);
});

test("sends opt-in notifications", async () => {
  const { hub, requests } = hubAnswering(() => Response.json({ queued: 1 }, { status: 202 }));
  const notification = {
    category: "wish",
    title: "Nytt önskemål",
    body: "En dryck",
    path: "/admin/shopping-list",
    idempotencyKey: "key",
  } as const;
  await hub.notify(["admin"], notification);
  expect(requests).toEqual([
    {
      method: "POST",
      path: "/api/v1/applications/klokkylen/notifications",
      scope: manage,
      body: { userIds: ["admin"], ...notification, enabledByDefault: false },
    },
  ]);
});

test("reads choices an admin never made as off, and saves both", async () => {
  const path = "/api/v1/applications/klokkylen/notification-preferences/user%2F1";
  const reading = hubAnswering(() => Response.json({ categories: { wish: true } }));
  expect(await reading.hub.readChoices("user/1")).toEqual({ "empty-report": false, wish: true });
  expect(reading.requests).toEqual([{ method: "GET", path, scope: manage }]);

  const saving = hubAnswering(() => new Response(null, { status: 204 }));
  await saving.hub.saveChoices("user/1", { "empty-report": true, wish: false });
  expect(saving.requests).toEqual([{ method: "PUT", path, scope: manage, body: { categories: { "empty-report": true, wish: false } } }]);
});

test("fails when Hub refuses", async () => {
  const { hub } = hubAnswering(() => Response.json({ code: "insufficient_scope" }, { status: 403 }));
  expect(hub.adminIds()).rejects.toThrow("CSK Hub answered 403");
});
