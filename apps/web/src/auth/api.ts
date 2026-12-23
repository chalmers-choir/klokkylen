import { isCancelledError, queryOptions, type QueryClient } from "@tanstack/react-query";
import {
  getSession,
  getSignInMethods,
  signInLocally as postLocalSignIn,
  signOut as postSignOut,
  type GetSessionResponse,
  type GetSignInMethodsResponse,
} from "~/api/generated";
import { ApiError, cancelPrivateRequests, isInvalidReply, subscribeToAccessRefusals } from "~/api/request";
import { claimDeviceData, forgetDeviceData } from "./device-data";

export type Session = GetSessionResponse;
export type SignInMethods = GetSignInMethodsResponse;

/** The signed-in member, or null when nobody is signed in. */
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async ({ signal, client }): Promise<Session | null> => {
    const reply = await getSession({ signal });
    signal.throwIfAborted();
    const session = reply.response?.status === 401 ? null : readReply(reply, "Det gick inte att läsa inloggningen. Försök igen.");
    if (session) claimDeviceData(session.accountId);
    await clearPreviousScope(client, session);
    return session;
  },
  staleTime: 60_000,
  refetchOnWindowFocus: "always",
});

export const signInMethodsQuery = queryOptions({
  queryKey: ["sign-in-methods"],
  queryFn: async ({ signal }): Promise<SignInMethods> =>
    readReply(await getSignInMethods({ signal }), "Det gick inte att nå Klokkylen. Försök igen."),
  staleTime: Infinity,
});

/** Session calls don't use apiRequest: they must survive the access changes that cancel private requests. */
function readReply<T>({ data, error, response }: { data?: T; error?: unknown; response?: Response }, message: string): T {
  if (data !== undefined) return data;
  if (isInvalidReply(error)) throw new ApiError(message, 502, "INVALID_RESPONSE");
  if (!response) throw error;
  throw new ApiError(message, response.status);
}

export function sameSessionScope(previous: Session | null | undefined, next: Session | null | undefined) {
  return previous?.accountId === next?.accountId && previous?.admin === next?.admin && previous?.renewalRequired === next?.renewalRequired;
}

async function clearPreviousScope(client: QueryClient, next: Session | null) {
  const previous = client.getQueryData(sessionQuery.queryKey);
  if (previous === undefined || sameSessionScope(previous, next)) return;

  const privateQueries = {
    predicate: ({ queryKey: [key] }: { queryKey: readonly unknown[] }) =>
      key !== sessionQuery.queryKey[0] && key !== signInMethodsQuery.queryKey[0],
  };
  cancelPrivateRequests();
  await client.cancelQueries(privateQueries, { silent: true });
  client.removeQueries(privateQueries);
  client.getMutationCache().clear();
}

export function watchSessionAccess(client: QueryClient) {
  return subscribeToAccessRefusals((code) => {
    const previous = client.getQueryData(sessionQuery.queryKey);
    if (!previous) return;

    void client.fetchQuery({ ...sessionQuery, staleTime: 0, retry: false }).catch(async (error: unknown) => {
      if (isCancelledError(error) || client.getQueryData(sessionQuery.queryKey) !== previous) return;
      const session =
        code === "SIGN_IN_REQUIRED"
          ? null
          : {
              ...previous,
              admin: false,
              renewalRequired: code === "HUB_RENEWAL_REQUIRED",
            };
      await clearPreviousScope(client, session);
      if (client.getQueryData(sessionQuery.queryKey) === previous) client.setQueryData(sessionQuery.queryKey, session);
    });
  });
}

export function hubSignInHref(returnTo: string) {
  return "/api/auth/sign-in?" + new URLSearchParams({ returnTo });
}

export async function signInLocally(role: "admin" | "member") {
  const { response } = await postLocalSignIn({ body: { role } });
  if (!response?.ok) throw new Error("Det gick inte att logga in lokalt.");
}

export async function signOut(client: QueryClient) {
  const message = "Det gick inte att logga ut. Försök igen.";
  const { error, response } = await postSignOut();
  if (!response) throw new Error(message, { cause: error });
  if (!response.ok) throw new ApiError(message, response.status);

  forgetDeviceData();
  await client.cancelQueries({ queryKey: sessionQuery.queryKey, exact: true });
  await clearPreviousScope(client, null);
  client.setQueryData(sessionQuery.queryKey, null);
}
