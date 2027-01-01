import { drizzle } from "drizzle-orm/postgres-js";
import type postgres from "postgres";
import { createApp, type AppOptions } from "../app";
import { createSessions, sessionCookie } from "./sessions";

export function memberTestApp(client: ReturnType<typeof postgres>, options: Pick<AppOptions, "notificationHub"> = {}) {
  const sessions = createSessions(drizzle({ client }));
  const app = createApp(client, { resolveViewer: sessions.resolveViewer, ...options });

  async function signIn({ admin = false, name = "Member", subject = crypto.randomUUID() } = {}) {
    const session = await sessions.issue({
      issuer: "https://hub.test",
      subject,
      displayName: name,
      admin,
    });
    return {
      accountId: session.accountId,
      subject,
      request(path: string, method = "GET", body?: unknown, headers?: Record<string, string>) {
        return app.request("/api" + path, {
          method,
          headers: { Cookie: `${sessionCookie(false)}=${session.token}`, "Content-Type": "application/json", ...headers },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      },
    };
  }

  return { app, signIn };
}

export const testDrink = () => ({
  name: "Test drink " + crypto.randomUUID(),
  kind: "unit",
  container: "can",
  shelf: "beer",
  barcodes: [],
  purchasePriceMinor: 1000,
  initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
});
