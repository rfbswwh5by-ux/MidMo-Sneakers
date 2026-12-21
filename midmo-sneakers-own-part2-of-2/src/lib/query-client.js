import { QueryClient } from "@tanstack/react-query";
import { isRateLimitError } from "@/lib/sync";

// One client per router: on the server getRouter() runs per request, so a shared
// client would render one visitor's cached query data into another visitor's page.
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // Inventory and sales change rarely between clicks, so a longer window keeps
        // repeated navigation from spending the app's request budget.
        staleTime: 60_000,
        gcTime: 10 * 60_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        // A busy server is waited out in the background; the screen keeps showing
        // what it already has instead of emptying out.
        retry: (failureCount, error) => (isRateLimitError(error) ? failureCount < 4 : failureCount < 1),
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      },
    },
  });