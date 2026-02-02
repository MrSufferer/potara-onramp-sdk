import LoadingSpinner from "@/components/loading-spinner";
import { usePrivacyFlow } from "@/hooks/use-privacy-flow";
import { useSwapPolling } from "@/hooks/use-swap-polling";
import { onrampResultAtom } from "@/state/atoms";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import z from "zod";

export const onrampCallbackSearchSchema = z.object({
  type: z.literal("intents"),
  action: z.literal("withdraw"),
  depositAddress: z.string(),
  network: z.string(),
  asset: z.coerce.string(),
  amount: z.coerce.string(),
  recipient: z.string(),
  intermediateAddress: z.string().optional(), // Optional for backward compatibility
});

export const Route = createFileRoute("/_layout/onramp/callback/")({
  component: RouteComponent,
  validateSearch: (search) => onrampCallbackSearchSchema.parse(search),
});

function RouteComponent() {
  const searchParams = Route.useSearch();
  const navigate = Route.useNavigate();
  const [privacyComplete, setPrivacyComplete] = useState(false);

  // Process privacy flow if intermediate address is present (new flow)
  const hasPrivacyFlow = !!searchParams.intermediateAddress;
  const { privacyStatus, isComplete: privacyIsComplete, isFailed: privacyFailed } = usePrivacyFlow(
    searchParams.amount || "0",
    hasPrivacyFlow, // Only enable if we have intermediate address
  );

  // Use the polling hook - only start after privacy is complete (if privacy flow is enabled)
  const shouldStartSwapPolling = !hasPrivacyFlow || privacyComplete;
  const { pollingStatus, pollingError } = useSwapPolling(
    shouldStartSwapPolling && searchParams.type === "intents" ? searchParams.depositAddress || "" : "",
  );

  // Update privacy complete state
  useEffect(() => {
    if (hasPrivacyFlow && privacyIsComplete) {
      setPrivacyComplete(true);
    }
  }, [hasPrivacyFlow, privacyIsComplete]);

  useEffect(() => {
    if (searchParams.type === "intents" && searchParams.depositAddress) {
      // Navigate to processing initially
      void navigate({
        to: "/onramp/processing",
      });

      // If privacy flow failed, show error
      if (hasPrivacyFlow && privacyFailed) {
        void navigate({
          to: "/onramp/error",
          search: {
            error: `Privacy flow failed: ${privacyStatus?.error || "Unknown error"}`,
          },
        });
        return;
      }

      // Watch polling status and navigate based on result
      if (pollingStatus === "success") {
        // Store the result in the atom before navigating
        const { store } = Route.useRouteContext();
        store.set(onrampResultAtom, {
          type: searchParams.type,
          action: searchParams.action,
          depositAddress: searchParams.depositAddress,
          network: searchParams.network,
          asset: searchParams.asset,
          amount: searchParams.amount,
          recipient: searchParams.recipient,
        });

        void navigate({
          to: "/onramp/complete",
        });
      }
      // Note: Failed states (FAILED, REFUNDED, EXPIRED) should stay on /onramp/processing
      // The processing component will display the failed state UI
      // Do not redirect to /onramp/error for swap failures
    } else {
      void navigate({
        to: "/onramp/error",
        search: {
          error: "Invalid onramp callback parameters.",
        },
      });
    }
  }, [searchParams, navigate, pollingStatus, pollingError, hasPrivacyFlow, privacyFailed, privacyStatus]);

  return (
    <div className="flex flex-col items-center justify-center text-center h-full p-4">
      <LoadingSpinner size="medium" />
      <p className="mt-3 text-sm text-muted-foreground">
        Finalizing your transaction...
      </p>
    </div>
  );
}
