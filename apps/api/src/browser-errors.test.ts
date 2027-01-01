import { expect, spyOn, test } from "bun:test";
import { browserErrorPath } from "@chalmers-choir/logging/browser-contract";
import { createApp } from "./app";
import { log } from "./log";

const origin = "https://klokkylen.example";
const report = JSON.stringify({ kind: "ReferenceError", asset: 42, line: 2, column: 3 });

test("public browser reports use the configured origin, shared validation and the app logger, without resolving a session", async () => {
  const logged = spyOn(log, "error");
  const resolveViewer = async () => {
    throw Error("Browser error reporting should never resolve a session");
  };
  try {
    const app = createApp(undefined, { resolveViewer, browserErrorOrigin: origin });
    const send = (body = report, headers: Record<string, string> = {}) =>
      app.request(browserErrorPath, { method: "POST", body, headers: { Origin: origin, "Content-Type": "application/json", ...headers } });
    expect((await send(report, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await send(report, { "Sec-Fetch-Site": "same-site" })).status).toBe(403);
    expect((await send(report, { "Content-Type": "text/plain" })).status).toBe(415);
    expect((await send(JSON.stringify({ kind: "Error", message: "test private data" }))).status).toBe(400);
    expect((await send("x".repeat(1025))).status).toBe(413);
    expect(logged).not.toHaveBeenCalled();
    const accepted = await send();
    expect(accepted.status).toBe(204);
    expect(accepted.headers.get("Cache-Control")).toBe("no-store");
    expect(logged.mock.calls).toEqual([["browser.error", { kind: "ReferenceError", asset: 42, line: 2, column: 3 }]]);
    const disabled = createApp(undefined, { resolveViewer });
    expect(
      (
        await disabled.request(browserErrorPath, {
          method: "POST",
          body: report,
          headers: { Origin: origin, "Content-Type": "application/json" },
        })
      ).status,
    ).toBe(403);
    expect(logged.mock.calls).toHaveLength(1);
    // The reporting path does not make inventory public.
    const guest = createApp(undefined, { resolveViewer: async () => null, browserErrorOrigin: origin });
    expect((await guest.request("/api/products")).status).toBe(401);
    expect((await guest.request(browserErrorPath)).status).toBe(401);
  } finally {
    logged.mockRestore();
  }
});
