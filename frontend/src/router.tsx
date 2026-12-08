import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { registerPwa } from "./lib/pwa";
import { routeTree } from "./routeTree.gen";

// App roda 100% no cliente (build SPA); o registro do service worker é no-op
// durante o prerender da shell.
registerPwa();

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
