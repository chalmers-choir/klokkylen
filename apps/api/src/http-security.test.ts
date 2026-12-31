import { expect, test } from "bun:test";
import { Hono } from "hono";
import { createApp } from "./app";
import { authRoutes } from "./auth/routes";
import { limitRequestRates, maxRequestBytes } from "./http-security";

function app() {
  return createApp(undefined, {
    resolveViewer: async () => null,
    authRoutes: authRoutes({ sessions: undefined, hub: undefined, localSignIn: false }),
    trustedOrigins: ["https://klokkylen.example"],
  });
}

const write = (headers: Record<string, string>) => ({
  method: "POST",
  headers: { "Content-Type": "text/plain", ...headers },
  body: "{}",
});

test("refuses writes a browser marks as coming from another site or origin", async () => {
  for (const headers of <Record<string, string>[]>[
    { "Sec-Fetch-Site": "cross-site" },
    { "Sec-Fetch-Site": "same-site" },
    { Origin: "https://evil.example" },
  ]) {
    const response = await app().request("/api/wishes/submit", write(headers));
    expect({ headers, status: response.status }).toEqual({ headers, status: 403 });
    expect(await response.json()).toMatchObject({ code: "CROSS_SITE_REQUEST" });
  }
});

test("lets same-origin, trusted-origin and non-browser writes through to the access check", async () => {
  for (const headers of <Record<string, string>[]>[
    { "Sec-Fetch-Site": "same-origin", Origin: "http://proxy.internal" },
    { Origin: "http://localhost" },
    { Origin: "https://klokkylen.example" },
    {},
  ]) {
    const response = await app().request("http://localhost/api/wishes/submit", write(headers));
    expect({ headers, status: response.status }).toEqual({ headers, status: 401 });
  }
  const read = await app().request("/api/products/fridge", { headers: { "Sec-Fetch-Site": "cross-site" } });
  expect(read.status).toBe(401);
});

test("refuses request bodies over the limit", async () => {
  const response = await app().request("/api/wishes/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "x".repeat(maxRequestBytes + 1),
  });
  expect(response.status).toBe(413);
  expect(await response.json()).toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
});

test("sends security headers and keeps route-specific ones", async () => {
  const response = await app().request("/api/auth/methods");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(response.headers.get("X-Frame-Options")).toBe("DENY");
  expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("answers 429 with Retry-After once a client passes its limits, per client and per window", async () => {
  let now = 0;
  const limited = new Hono().use(
    "*",
    limitRequestRates({ requests: 4, writes: 2, windowMs: 60_000 }, () => now),
  );
  limited.all("*", (c) => c.body(null, 204));
  const send = (headers: Record<string, string>, method = "GET") => limited.request("/", { method, headers });
  const alice = { cookie: "__Host-klokkylen_session=alice" };

  expect((await send(alice, "POST")).status).toBe(204);
  expect((await send(alice, "POST")).status).toBe(204);
  now = 15_000;
  const third = await send(alice, "POST");
  expect(third.status).toBe(429);
  expect(third.headers.get("Retry-After")).toBe("45");
  expect(await third.json()).toMatchObject({ code: "RATE_LIMITED" });
  expect((await send(alice)).status).toBe(204);
  expect((await send(alice)).status).toBe(429);

  // Other sessions and addresses count on their own, and a new window starts afresh.
  expect((await send({ cookie: "klokkylen_session=bob" }, "POST")).status).toBe(204);
  expect((await send({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }, "POST")).status).toBe(204);
  now = 60_000;
  expect((await send(alice, "POST")).status).toBe(204);
});

test("caps product JSON and link previews separately", async () => {
  for (const [path, size] of [
    ["/api/products", 512 * 1024],
    ["/api/products/import-photo", 16 * 1024],
  ] as const) {
    expect((await app().request(path, { method: "POST", body: "x".repeat(size + 1) })).status).toBe(413);
  }
});
