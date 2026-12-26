import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { getStockPurchase, listStockPurchases } from "~/api/generated";
import { apiRequest } from "~/api/request";
import { sessionQuery, signInMethodsQuery, signOut, watchSessionAccess, type Session } from "./api";

const admin: Session = { accountId: "7c19149e-80a2-448c-8bec-d9b714f07cb6", name: "Alice", admin: true, renewalRequired: false };
const member: Session = { ...admin, admin: false };
const renewal: Session = { ...member, renewalRequired: true };
const privateKey = ["stock-purchases", "receipt-id"];
let fetchMock: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;

beforeEach(() => {
  fetchMock = spyOn(globalThis, "fetch");
});
afterEach(() => {
  fetchMock.mockRestore();
});

function mockFetch(implementation: (path: string, signal: AbortSignal) => Response | Promise<Response>) {
  fetchMock.mockImplementation(
    Object.assign(
      (input: RequestInfo | URL) =>
        Promise.resolve(input as Request).then(({ url, signal }) => implementation(new URL(url).pathname, signal)),
      {
        preconnect: globalThis.fetch.preconnect,
      },
    ),
  );
}

function seedClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionQuery.queryKey, admin);
  client.setQueryData(signInMethodsQuery.queryKey, { hub: true, local: false });
  client.setQueryData(privateKey, { total: 250 });
  client.getMutationCache().build(client, {});
  return client;
}

test.each([
  ["a role downgrade", member],
  ["Hub renewal", renewal],
  ["an account change", { ...admin, accountId: "b8584f31-2805-4959-894e-061971735d8e" }],
  ["session expiry", null],
] as const)("clears private queries and mutations after %s", async (_reason, next) => {
  const client = seedClient();
  mockFetch(() => (next ? Response.json(next) : new Response(null, { status: 401 })));

  try {
    expect(await client.fetchQuery({ ...sessionQuery, staleTime: 0 })).toEqual(next);
    expect(client.getQueryData(privateKey)).toBeUndefined();
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    expect(client.getQueryData(signInMethodsQuery.queryKey)).toEqual({ hub: true, local: false });
  } finally {
    client.clear();
  }
});

test("an access refusal refreshes the session and discards responses from its old scope", async () => {
  const client = seedClient();
  const stop = watchSessionAccess(client);
  const response = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<AbortSignal>();
  mockFetch((path, signal) => {
    if (path === "/api/auth/session") return Response.json(member);
    if (path === "/api/stock-purchases/pending") {
      started.resolve(signal);
      return response.promise;
    }
    return Response.json({ code: "ADMIN_REQUIRED" }, { status: 403 });
  });

  try {
    const pending = apiRequest((options) => getStockPurchase({ path: { id: "pending" }, ...options }), "Fel");
    const signal = await started.promise;
    await expect(apiRequest((options) => listStockPurchases(options), "Fel")).rejects.toMatchObject({
      status: 403,
      code: "ADMIN_REQUIRED",
    });
    // The watcher must initiate the refresh; reading the fresh cache can return before it finishes.
    const refresh = client.getQueryCache().find({ queryKey: sessionQuery.queryKey, exact: true })?.promise;
    if (refresh) expect(await refresh).toEqual(member);
    expect(client.getQueryData(sessionQuery.queryKey)).toEqual(member);
    expect(client.getQueryData(privateKey)).toBeUndefined();
    expect(signal.aborted).toBe(true);
    response.resolve(Response.json({ total: 100 }));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  } finally {
    stop();
    client.clear();
  }
});

test("an interrupted sign-out keeps the session and permits a retry", async () => {
  const client = seedClient();
  let attempt = 0;
  mockFetch(() => {
    attempt += 1;
    if (attempt === 1) throw new TypeError("Network error");
    return new Response(null, { status: attempt === 2 ? 503 : 204 });
  });

  try {
    await expect(signOut(client)).rejects.toThrow("Det gick inte att logga ut");
    await expect(signOut(client)).rejects.toMatchObject({ status: 503 });
    expect(client.getQueryData(sessionQuery.queryKey)).toEqual(admin);
    expect(client.getQueryData(privateKey)).toEqual({ total: 250 });

    await signOut(client);
    expect(client.getQueryData(sessionQuery.queryKey)).toBeNull();
    expect(client.getQueryData(privateKey)).toBeUndefined();
  } finally {
    client.clear();
  }
});
