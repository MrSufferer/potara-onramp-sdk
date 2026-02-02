import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { createStore, Provider } from "jotai";
import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import { routeTree } from "./routeTree.gen";
import { oneClickStatusAtom } from "./state/atoms";
import type { StatusResponseData } from "./lib/one-click-api";
import { SolanaWalletProvider } from "./lib/solana-wallet";

import type { TargetAsset } from "@potara/onramp-types";

export interface RouterContext {
  queryClient: QueryClient;
  store: ReturnType<typeof createStore>;
  sessionId: string;
  target?: TargetAsset;
}

const queryClient = new QueryClient();
const store = createStore();

// Expose store and test helpers on window for testing
if (typeof window !== "undefined") {
  (window as any).__POTARA_TEST_STORE__ = store;
  (window as any).__POTARA_TEST_HELPERS__ = {
    setOneClickStatus: (status: StatusResponseData) => {
      store.set(oneClickStatusAtom, status);
    },
  };
}

const router = createRouter({
  routeTree,
  context: {
    store,
    queryClient,
    // These will be injected by root route's validateSearch and beforeLoad
    sessionId: "",
    target: undefined,
  },
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const rootElement = document.getElementById("root")!;
if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement);
  const network = import.meta.env.VITE_SOLANA_NETWORK || "mainnet-beta";
  const rpcUrl = import.meta.env.VITE_SOLANA_RPC_URL;

  root.render(
    <StrictMode>
      <SolanaWalletProvider network={network as any} rpcUrl={rpcUrl}>
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </Provider>
      </SolanaWalletProvider>
    </StrictMode>,
  );
}
