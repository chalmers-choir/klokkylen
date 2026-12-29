import { applicationAuth, type LoginTransaction } from "@chalmers-choir/auth";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import { hasKlokkylAdminRole } from "./hub-roles";
import { sessionLifetimeMs, type FetchUserInfo, type SignedInMember } from "./sessions";

export const hubCallbackPath = "/api/auth/callback";

export function configureHub(
  env: NodeJS.ProcessEnv,
  consumeLogin: (digest: string, expiresAt: number) => Promise<boolean> = async () => false,
) {
  const auth = applicationAuth("klokkylen", env, {
    hub: "optional",
    local: { hub: "optional" },
    sessionLifetimeMs,
  });
  const { HUB_TOKEN_KEY } = env;
  const tokenKey = HUB_TOKEN_KEY ? Buffer.from(HUB_TOKEN_KEY, "base64") : undefined;
  if (
    tokenKey &&
    (tokenKey.length !== 32 ||
      tokenKey.toString("base64") !== HUB_TOKEN_KEY ||
      (auth.config &&
        [auth.config.cookieSecret, auth.config.clientSecret].some(
          (secret) => secret === HUB_TOKEN_KEY || tokenKey.equals(Buffer.from(secret)),
        )))
  ) {
    throw new Error("Set HUB_TOKEN_KEY to a separate random key generated with openssl rand -base64 32");
  }

  if (!auth.config || !tokenKey)
    return {
      origin: auth.origin,
      hub: undefined,
      tokenKey: undefined,
      status: auth.config ? "✗ Hub sign-in missing HUB_TOKEN_KEY" : auth.status,
    };

  const hub = auth.signIn({
    callbackPath: hubCallbackPath,
    consumeLogin,
    fetchHub: fetchWithRequestId as Parameters<typeof auth.signIn>[0]["fetchHub"],
  });

  async function finish(search: string, transaction: LoginTransaction): Promise<SignedInMember> {
    const { identity, profile, accessToken, accessTokenExpiresAt } = await hub.finish(search, transaction);
    if (!profile) throw new Error("Invalid Hub sign-in");
    return {
      issuer: identity.issuer,
      subject: identity.subject,
      sid: identity.sid,
      displayName: typeof profile.name === "string" ? profile.name.trim() || null : null,
      hubAccessToken: accessToken,
      hubTokenExpiresAt: accessTokenExpiresAt,
      admin: hasKlokkylAdminRole(profile),
    };
  }

  const fetchUserInfo: FetchUserInfo = hub.fetchUserInfo;
  return {
    origin: auth.origin,
    hub: {
      begin: hub.begin,
      finish,
      fetchUserInfo,
      issuer: auth.config.expectedIssuer,
      secure: auth.config.origin.protocol === "https:",
      cookies: auth.cookies,
    },
    tokenKey,
    status: auth.status,
  };
}

export type HubAuthorization = ReturnType<typeof configureHub>;
export type HubSignIn = NonNullable<HubAuthorization["hub"]>;
