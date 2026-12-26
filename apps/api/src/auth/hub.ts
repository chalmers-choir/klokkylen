import {
  createAuthCookies,
  createHubSignIn as createSharedSignIn,
  readHubConfig as readSharedConfig,
  type LoginTransaction,
} from "@chalmers-choir/auth";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import { hasKlokkylAdminRole } from "./hub-roles";
import type { FetchUserInfo, SignedInMember } from "./sessions";

export const hubCallbackPath = "/api/auth/callback";

export function readHubConfig(env: NodeJS.ProcessEnv) {
  const settings = readSharedConfig(env);
  const { HUB_TOKEN_KEY, COOKIE_SECRET, OIDC_CLIENT_SECRET } = env;
  const tokenKey = HUB_TOKEN_KEY ? Buffer.from(HUB_TOKEN_KEY, "base64") : undefined;
  if (
    tokenKey &&
    (tokenKey.length !== 32 ||
      tokenKey.toString("base64") !== HUB_TOKEN_KEY ||
      [COOKIE_SECRET, OIDC_CLIENT_SECRET].some(
        (secret) => secret && (secret === HUB_TOKEN_KEY || tokenKey.toString("base64") === Buffer.from(secret).toString("base64")),
      ))
  ) {
    throw new Error("Set HUB_TOKEN_KEY to a separate random key generated with openssl rand -base64 32");
  }
  return settings && tokenKey ? { ...settings, tokenKey } : undefined;
}

export type HubConfig = NonNullable<ReturnType<typeof readHubConfig>>;
type SharedOptions = Parameters<typeof createSharedSignIn>[1];

export function createHubSignIn(settings: HubConfig) {
  const hub = createSharedSignIn(settings, {
    callbackPath: hubCallbackPath,
    fetchHub: fetchWithRequestId as SharedOptions["fetchHub"],
  });
  const cookies = createAuthCookies({ ...settings, repository: "klokkylen" });

  async function finish(search: string, transaction: LoginTransaction): Promise<SignedInMember> {
    const { identity, profile, accessToken, accessTokenExpiresAt } = await hub.finish(search, transaction);
    if (!profile) throw new Error("Invalid Hub sign-in");
    return {
      issuer: identity.issuer,
      subject: identity.subject,
      displayName: typeof profile.name === "string" ? profile.name.trim() || null : null,
      hubAccessToken: accessToken,
      hubTokenExpiresAt: accessTokenExpiresAt,
      admin: hasKlokkylAdminRole(profile),
    };
  }

  const fetchUserInfo: FetchUserInfo = hub.fetchUserInfo;
  return {
    begin: hub.begin,
    finish,
    fetchUserInfo,
    issuer: settings.expectedIssuer,
    secure: settings.origin.protocol === "https:",
    cookies,
  };
}
export type HubSignIn = ReturnType<typeof createHubSignIn>;

export function hubStatus(env: NodeJS.ProcessEnv) {
  const missing = ["OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "APP_ORIGIN", "COOKIE_SECRET", "HUB_TOKEN_KEY"].filter(
    (name) => !env[name],
  );
  return missing.length ? "✗ Hub sign-in missing " + missing.join(", ") : "✓ Hub sign-in";
}
