import { applicationAuth, type LoginTransaction } from "@chalmers-choir/auth";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import type { ApplicationRuntime } from "@chalmers-choir/runtime";
import { hasKlokkylAdminRole } from "./hub-roles";
import { sessionLifetimeMs, type SignedInMember } from "./sessions";

export const hubCallbackPath = "/api/auth/callback";

export function configureHub(
  runtime: ApplicationRuntime,
  env: NodeJS.ProcessEnv,
  consumeLogin: (digest: string, expiresAt: number) => Promise<boolean> = async () => false,
) {
  const auth = applicationAuth(runtime, env, {
    hub: "optional",
    local: { hub: "optional" },
    sessionLifetimeMs,
  });
  if (!auth.config) return { origin: auth.origin, hub: undefined, status: auth.status };

  const hub = auth.signIn({
    callbackPath: hubCallbackPath,
    consumeLogin,
    fetchHub: fetchWithRequestId as Parameters<typeof auth.signIn>[0]["fetchHub"],
  });

  async function finish(search: string, transaction: LoginTransaction): Promise<SignedInMember> {
    const { identity, profile } = await hub.finish(search, transaction);
    if (!profile) throw new Error("Invalid Hub sign-in");
    return {
      issuer: identity.issuer,
      subject: identity.subject,
      sid: identity.sid,
      displayName: typeof profile.name === "string" ? profile.name.trim() || null : null,
      admin: hasKlokkylAdminRole(profile),
    };
  }

  return {
    origin: auth.origin,
    hub: {
      begin: hub.begin,
      finish,
      issuer: auth.config.expectedIssuer,
      secure: auth.config.origin.protocol === "https:",
      cookies: auth.cookies,
    },
    status: auth.status,
  };
}

export type HubAuthorization = ReturnType<typeof configureHub>;
export type HubSignIn = NonNullable<HubAuthorization["hub"]>;
