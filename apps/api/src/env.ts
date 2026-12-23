/** Names used before the shared application contract, by the name that replaced them. */
const formerNames = {
  APP_ORIGIN: "KLOKKYLEN_ORIGIN",
  PORT: "API_PORT",
  OIDC_ISSUER: "KLOKKYLEN_HUB_ISSUER",
  OIDC_CLIENT_ID: "KLOKKYLEN_HUB_CLIENT_ID",
  OIDC_CLIENT_SECRET: "KLOKKYLEN_HUB_CLIENT_SECRET",
  COOKIE_SECRET: "KLOKKYLEN_COOKIE_SECRET",
  HUB_TOKEN_KEY: "KLOKKYLEN_HUB_TOKEN_KEY",
};

/**
 * The environment with settings under their current names. A former name counts only while the
 * current one is empty. Remove this once every deployed stack uses the current names.
 */
export function readEnv(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...source };
  for (const [name, former] of Object.entries(formerNames)) env[name] ||= env[former];
  return env;
}
