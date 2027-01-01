import { browserErrorKinds, browserErrorPath } from "@chalmers-choir/logging/browser-contract";
import { browserErrorReporter } from "@chalmers-choir/logging/hono";
import type { Hono } from "hono";
import * as z from "zod";
import type { ViewerEnv } from "./auth/viewer";
import { log } from "./log";
import { operation } from "./openapi";

// Describe the shared wire format without parsing first. The shared reporter owns validation, size and time limits.
const kind = z.enum(browserErrorKinds);
const body = z.union([
  z.strictObject({ kind }),
  z.strictObject({
    kind,
    asset: z.number().int().min(0).max(0xffffffff),
    line: z.number().int().min(1).max(1_000_000),
    column: z.number().int().min(1).max(100_000_000),
  }),
]);

export function registerBrowserErrors(app: Hono<ViewerEnv>, origin: string | undefined) {
  app.post(
    browserErrorPath.slice("/api".length),
    operation({
      id: "reportBrowserError",
      summary: "Report a sanitized unexpected browser exception from the configured origin",
      body,
      status: 204,
      failures: {
        400: { description: "Invalid report" },
        403: { description: "Reports disabled or origin refused" },
        408: { description: "Timed out reading report" },
        413: { description: "Report too large" },
        415: { description: "Expected JSON" },
        429: { description: "Reporting limit exceeded" },
      },
    }),
    browserErrorReporter<ViewerEnv>({ logger: log, origin }),
  );
}
