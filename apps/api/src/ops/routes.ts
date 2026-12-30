import { TokenVerificationError } from "@chalmers-choir/api";
import { readRemoteCommandRequest, RemoteCommandRejection } from "@chalmers-choir/maintenance/commands";
import { describeDiagnostics, type ReadDiagnosticDescriptor } from "@chalmers-choir/maintenance/diagnostics";
import { Hono } from "hono";
import * as z from "zod";
import { operation } from "../openapi";
import { isStorageCleanupRequest, storageCleanupId, storageCleanupRoute } from "./maintenance";
import type { OpsReceiver } from "./receiver";

const environments = ["development", "staging", "production"] as const;
const descriptors = [
  {
    id: "storage",
    label: "Managed files",
    description: "Live and non-live managed rows, cleanup eligibility and deferred retries.",
    effect: "read",
    environments,
  },
  {
    id: "storage-inventory",
    label: "Bucket inventory",
    description: "Bounded, approximate bucket counts and bytes; partial scans report observed totals.",
    effect: "read",
    environments,
  },
] satisfies readonly ReadDiagnosticDescriptor[];

const runtime = z.object({ appId: z.literal("klokkylen"), environment: z.enum(environments), version: z.string() });
const observation = z.object({ feature: z.string(), checkedAt: z.string(), reuseMs: z.number().optional() });
const checkSchema = z.discriminatedUnion("state", [
  observation.extend({ state: z.literal("off") }),
  observation.extend({ state: z.literal("ok"), durationMs: z.number() }),
  observation.extend({ state: z.literal("failed"), durationMs: z.number(), reason: z.enum(["timeout", "error"]) }),
]);
const diagnosticsSchema = z.array(
  z.object({
    id: z.string(),
    label: z.string(),
    description: z.string(),
    effect: z.literal("read"),
    environments: z.array(z.enum(environments)),
    parameters: z.tuple([]),
  }),
);
const resultSchema = z.union([
  z.object({
    state: z.enum(["ok", "partial"]),
    checkedAt: z.string(),
    values: z.record(z.string(), z.union([z.number(), z.boolean(), z.null()])),
  }),
  z.object({ state: z.literal("unavailable"), checkedAt: z.string() }),
]);
const maintenanceCatalogSchema = z.object({
  runtime,
  commands: z.array(
    z.object({
      id: z.string(),
      group: z.string(),
      label: z.string(),
      effect: z.enum(["read", "write"]),
      change: z.string().optional(),
      destructive: z.boolean(),
      environments: z.array(z.enum(environments)),
      parameters: z.tuple([]),
      metricKeys: z.array(z.string()),
    }),
  ),
});
const commandRequestSchema = z.strictObject({
  requestId: z.uuidv4(),
  expectedVersion: z.string(),
  actorId: z.string().regex(/^github:[1-9][0-9]{0,19}$/),
});
const execution = z.object({
  runtime,
  commandId: z.literal(storageCleanupId),
  requestId: z.uuidv4(),
  startedAt: z.string(),
  reportedAt: z.string(),
});
const commandResultSchema = z.union([
  execution.extend({
    outcome: z.enum(["succeeded", "partial", "failed"]),
    values: z.object({
      detached: z.number().int().nonnegative(),
      deleted: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
    }),
  }),
  execution.extend({ outcome: z.literal("unknown") }),
]);
const commandErrorSchema = z.object({
  code: z.enum(["invalid-request", "not-found", "version-mismatch", "request-conflict", "busy", "capacity", "audit-unavailable"]),
});
const errorSchema = z.object({
  code: z.enum(["invalid_token", "insufficient_scope", "hub_unavailable", "diagnostics_disabled", "not_found", "method_not_allowed"]),
});
const failures = {
  401: { description: "Missing or invalid service bearer token", response: errorSchema },
  403: { description: "Missing diagnostics scope", response: errorSchema },
  503: { description: "Hub verification or diagnostics unavailable", response: errorSchema },
};

export function opsRoutes(receiver?: OpsReceiver) {
  const routes = new Hono<{ Variables: { receiver: OpsReceiver; verifiedServiceId: string } }>();
  routes.use("*", async (c, next) => {
    if (!receiver) return c.json({ code: "diagnostics_disabled" }, 503);
    const cleanup = isStorageCleanupRequest(c.req.method, c.req.path);
    if (c.req.method !== "GET" && !cleanup) {
      c.header("Allow", "GET");
      return c.json({ code: "method_not_allowed" }, 405);
    }
    try {
      const verify = cleanup ? receiver.verifyStorageCleanup : receiver.verify;
      const { clientId } = await verify(c.req.header("Authorization") ?? null);
      if (cleanup) c.set("verifiedServiceId", clientId);
    } catch (error) {
      const code = error instanceof TokenVerificationError ? error.code : "hub_unavailable";
      if (code === "invalid_token") {
        c.header("WWW-Authenticate", 'Bearer error="invalid_token"');
        return c.json({ code }, 401);
      }
      if (code === "insufficient_scope") return c.json({ code }, 403);
      return c.json({ code }, 503);
    }
    c.set("receiver", receiver);
    return next();
  });

  // These handlers can only run after the machine verifier above, independent of member auth.
  routes.get(
    "/feature-health",
    operation({
      id: "getOpsFeatureHealth",
      summary: "Machine bearer only: observe application feature health",
      response: z.object({ runtime, checks: z.array(checkSchema) }),
      failures,
    }),
    async (c) => {
      const { runtime, checks } = c.get("receiver");
      return c.json({ runtime, checks: await checks() });
    },
  );
  routes.get(
    "/diagnostics",
    operation({
      id: "getOpsDiagnostics",
      summary: "Machine bearer only: list supported read-only diagnostics",
      response: z.object({ runtime, diagnostics: diagnosticsSchema }),
      failures,
    }),
    (c) => {
      const { runtime } = c.get("receiver");
      return c.json({ runtime, diagnostics: describeDiagnostics(descriptors, runtime.environment) });
    },
  );
  routes.get(
    "/diagnostics/:id",
    operation({
      id: "getOpsDiagnostic",
      summary: "Machine bearer only: run one read-only diagnostic",
      response: z.object({ runtime, result: resultSchema }),
      failures: { ...failures, 404: { description: "Unknown diagnostic", response: errorSchema } },
    }),
    async (c) => {
      const { runtime, diagnostics } = c.get("receiver");
      switch (c.req.param("id")) {
        case "storage":
          return c.json({ runtime, result: await diagnostics.storage() });
        case "storage-inventory":
          return c.json({ runtime, result: await diagnostics.inventory() });
        default:
          return c.json({ code: "not_found" }, 404);
      }
    },
  );
  routes.get(
    "/maintenance",
    operation({
      id: "getOpsMaintenance",
      summary: "Machine bearer only: list permitted remote maintenance commands",
      response: maintenanceCatalogSchema,
      failures,
    }),
    (c) => c.json(c.get("receiver").commands.catalog()),
  );
  routes.post(
    storageCleanupRoute,
    operation({
      id: "runOpsStorageCleanup",
      summary: "Machine bearer with storage-cleanup.run scope only: reclaim eligible managed files",
      body: commandRequestSchema,
      response: commandResultSchema,
      failures: {
        ...failures,
        400: { description: "Malformed or oversized command request", response: commandErrorSchema },
        404: { description: "Command not available", response: commandErrorSchema },
        409: { description: "Version mismatch, conflict or busy", response: commandErrorSchema },
        503: {
          description: "Verification, diagnostics, audit or capacity unavailable",
          response: z.union([errorSchema, commandErrorSchema]),
        },
      },
    }),
    async (c) => {
      try {
        const request = await readRemoteCommandRequest(c.req.raw);
        return c.json(await c.get("receiver").commands.execute(storageCleanupId, request, c.get("verifiedServiceId")));
      } catch (error) {
        if (error instanceof RemoteCommandRejection) return c.json({ code: error.reason }, error.status);
        throw error;
      }
    },
  );
  routes.all("*", (c) => c.json({ code: "not_found" }, 404));
  return routes;
}
