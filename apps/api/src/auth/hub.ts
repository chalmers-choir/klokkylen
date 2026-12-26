import {
  createAuthCookies,
  createHubSignIn as createSharedSignIn,
  readHubConfig as readSharedConfig,
  remoteLogoutVerifier,
  type LoginTransaction,
  type LogoutEvent,
} from "@chalmers-choir/auth";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import { hasKlokkylAdminRole } from "./hub-roles";
import type { FetchUserInfo, SignedInMember } from "./sessions";

export const hubCallbackPath = "/api/auth/callback";

export class LogoutVerificationUnavailable extends Error {
  constructor() {
    super("Hub logout verification unavailable");
  }
}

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

export function createHubSignIn(settings: HubConfig, consumeLogin?: SharedOptions["consumeLogin"]) {
  const hub = createSharedSignIn(settings, {
    callbackPath: hubCallbackPath,
    fetchHub: fetchWithRequestId as SharedOptions["fetchHub"],
    consumeLogin,
  });
  const cookies = createAuthCookies({ ...settings, repository: "klokkylen" });

  async function finish(search: string, transaction: LoginTransaction): Promise<SignedInMember> {
    const { identity, claims, profile, accessToken, accessTokenExpiresAt } = await hub.finish(search, transaction);
    if (!profile || typeof claims.iat !== "number" || !Number.isSafeInteger(claims.iat)) throw new Error("Invalid Hub sign-in");
    return {
      issuer: identity.issuer,
      subject: identity.subject,
      hubSessionId: identity.sid,
      hubTokenIssuedAt: new Date(claims.iat * 1000),
      displayName: typeof profile.name === "string" ? profile.name.trim() || null : null,
      hubAccessToken: accessToken,
      hubTokenExpiresAt: accessTokenExpiresAt,
      admin: hasKlokkylAdminRole(profile),
    };
  }

  // The signing key URI and algorithms come from verified discovery, not from a caller's JWT.
  let verify: ReturnType<typeof remoteLogoutVerifier> | undefined;
  async function verifyLogout(token: string): Promise<LogoutEvent> {
    if (!verify) {
      try {
        const metadata = (await hub.discover()).serverMetadata();
        if (!metadata.jwks_uri || !metadata.id_token_signing_alg_values_supported?.length) throw new Error("Hub signing keys unavailable");
        verify = remoteLogoutVerifier(settings, metadata.jwks_uri, [...metadata.id_token_signing_alg_values_supported], fetchWithRequestId);
      } catch {
        throw new LogoutVerificationUnavailable();
      }
    }
    try {
      return await verify(token);
    } catch (error) {
      // Transport/key-service failures are retryable, while invalid token claims and signatures are not.
      if (
        error instanceof TypeError ||
        (error instanceof Error && "code" in error && ["ERR_JWKS_TIMEOUT", "ERR_JOSE_GENERIC"].includes(String(error.code)))
      )
        throw new LogoutVerificationUnavailable();
      throw error;
    }
  }

  const fetchUserInfo: FetchUserInfo = hub.fetchUserInfo;
  return {
    begin: hub.begin,
    finish,
    fetchUserInfo,
    verifyLogout,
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
