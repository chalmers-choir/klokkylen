import { expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import { sessionQuery } from "~/auth/api";
import { prefetchNavigation } from "./navigation-prefetch";
import { routeTree } from "./routeTree.gen";

const admin = { accountId: "028fe840-a89f-4b07-b925-333c31f053bc", name: "Test admin", admin: true };
const testRecordId = "b5706cbc-475d-441b-8a8c-a8fc296078d6";
const testStockPurchase = {
  id: testRecordId,
  status: "saved",
  effectiveAt: "2026-12-09T09:00:00.000Z",
  recordedAt: "2026-12-09T09:00:00.000Z",
  supplier: null,
  accountId: null,
  savedBy: null,
  backdatingReason: null,
  voidedAt: null,
  voidedBy: null,
  voidReason: null,
  receiptTotalMinor: null,
  pantMinor: null,
  returnedPantMinor: 0,
  note: null,
  lines: [],
  movements: [],
};

function navigation(path: string, session = admin) {
  const requests: string[] = [];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const history = createMemoryHistory({ initialEntries: [path] });
  const router = createRouter({
    routeTree,
    history,
    isServer: false,
    origin: "https://klokkylen.test",
    context: { queryClient: client },
    defaultPreloadStaleTime: 0,
  });
  const fetch = spyOn(globalThis, "fetch");
  fetch.mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL) => {
        const { pathname, search } = new URL((input as Request).url);
        const path = pathname + search;
        requests.push(path);
        const figures = {
          purchaseValueMinor: 0,
          sellingValueMinor: 0,
          averagePurchasePriceMinor: null,
          stockSize: 0,
          unknownCost: 0,
          missingSellingPrice: 0,
          unknownMeasurements: 0,
        };
        const totals = {
          knownPurchaseValueMinor: 0,
          sellingValueMinor: 0,
          unknownCostUnits: 0,
          unknownCostBottles: 0,
          inventory: { drinks: figures, liquor: figures },
        };
        const profit = { amountMinor: null, unrecordedSales: 0, unvalued: 0 };
        const at = "2026-12-09T09:00:00.000Z";
        const replies = {
          "/api/auth/session": session,
          [`/api/stock-purchases/${testRecordId}`]: testStockPurchase,
          "/api/products": { products: [], today: "2026-12-09" },
          "/api/valuation": {
            ...totals,
            at,
            negativeBalances: [],
            uncostedDrinks: [],
            drinkPurchaseValueMinor: 0,
            liquorPurchaseValueMinor: 0,
          },
          ["/api/history" + search]: {
            from: at,
            through: at,
            points: [],
            estimatedProfit: { drinks: profit, liquor: profit },
            topSellers: { drinks: [], liquor: [] },
          },
          "/api/shopping-list": { belowMinimum: [], wishes: [] },
        };
        return Response.json(replies[path as keyof typeof replies] ?? []);
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  return {
    requests,
    router,
    client,
    navigate: (to: string) => {
      history.push(to);
      return router.load();
    },
    close: () => {
      client.clear();
      fetch.mockRestore();
      history.destroy();
    },
  };
}

test("cold navigation loads each page's data once and warm navigation reuses it", async () => {
  const { requests, router, navigate, close } = navigation("/");
  try {
    await router.load();
    expect(requests.splice(0)).toEqual(["/api/auth/session", "/api/liquor", "/api/products/fridge"]);
    await navigate("/admin/records");
    expect(requests.splice(0)).toEqual(["/api/records?limit=50"]);
    await navigate("/admin/inventory?range=30");
    expect(requests.splice(0).sort()).toEqual(["/api/history?range=30", "/api/valuation"]);
    await navigate("/admin/shopping-list");
    expect(requests.splice(0)).toEqual(["/api/shopping-list"]);
    await navigate("/");
    await navigate("/admin/records");
    await navigate("/admin/inventory?range=30");
    expect(requests).toEqual([]);
  } finally {
    close();
  }
});

test("a link to a catalogue product loads the catalogue and keeps the selected product in the URL", async () => {
  const { requests, router, close } = navigation(`/admin/products?product=${testRecordId}`);
  try {
    await router.load();
    expect(requests).toEqual(["/api/auth/session", "/api/products"]);
    expect(router.state.matches.at(-1)?.search).toMatchObject({ product: testRecordId });
  } finally {
    close();
  }
});

test("an admin's first-page caches are filled before visiting any tab", async () => {
  const { requests, client, router, navigate, close } = navigation("/");
  try {
    await router.load();
    requests.splice(0);
    await prefetchNavigation(client, admin, new AbortController().signal);
    expect(requests.splice(0).sort()).toEqual([
      "/api/history?range=7",
      "/api/products",
      "/api/records?limit=50",
      "/api/reports",
      "/api/representation?limit=50",
      "/api/shopping-list",
      "/api/valuation",
      "/api/waste?limit=50",
    ]);
    // The default views immediately use the prefilled cache, without fetching on navigation.
    for (const path of [
      "/admin/stock",
      "/admin/shopping-list",
      "/admin/records",
      "/admin/products",
      "/admin/reports",
      "/admin/write-offs",
      "/admin/write-offs?kind=representation",
      "/admin/inventory",
      "/",
    ]) {
      await navigate(path);
    }
    expect(requests).toEqual([]);
  } finally {
    close();
  }
});

test("normal members warm only the fridge and stale admin scopes never start background loading", async () => {
  const member = { ...admin, admin: false };
  const { requests, client, router, close } = navigation("/", member);
  try {
    await router.load();
    expect(requests.splice(0)).toEqual(["/api/auth/session", "/api/products/fridge"]);
    client.removeQueries({ queryKey: ["fridge"] });
    await prefetchNavigation(client, member, new AbortController().signal);
    expect(requests.splice(0)).toEqual(["/api/products/fridge"]);
    await prefetchNavigation(client, admin, new AbortController().signal);
    expect(requests).toEqual([]);
    client.setQueryData(sessionQuery.queryKey, null);
    await prefetchNavigation(client, member, new AbortController().signal);
    expect(requests).toEqual([]);
  } finally {
    close();
  }
});
