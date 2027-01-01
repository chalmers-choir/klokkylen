import { installBrowserErrorReporting } from "@chalmers-choir/logging/browser";
import { isCancelledError, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ApiError } from "~/api/request";
import { watchSessionAccess } from "~/auth/api";
import { RouteError, RoutePending } from "./route-status";
import { routeTree } from "./routeTree.gen";
import "./styles.css";

const browserErrors = installBrowserErrorReporting({
  ignore: (error) => error instanceof ApiError || isCancelledError(error) || (error instanceof Error && error.cause instanceof TypeError),
});
import.meta.hot?.dispose(browserErrors.dispose);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status < 500),
    },
  },
});

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  defaultPreloadDelay: 50,
  defaultPreloadStaleTime: 0,
  defaultPendingComponent: RoutePending,
  defaultErrorComponent: RouteError,
  defaultOnCatch: (error) => browserErrors.report(error),
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const stopWatchingAccess = watchSessionAccess(queryClient);
import.meta.hot?.dispose(stopWatchingAccess);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
