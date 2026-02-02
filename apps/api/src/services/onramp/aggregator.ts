import type {
  OnrampConfigResponse,
  OnrampInitResponse,
  OnrampInitRequest,
  TargetAsset,
} from "@potara/onramp-types";
import { getAssetSymbol } from "@potara/onramp-types";
import { Keypair } from "@solana/web3.js";
import { ProviderError } from "../../lib/errors";
import { OnrampSessionContext } from "../../middleware/onramp-session";
import { DEFAULT_PROVIDER } from "./providers/provider-config";
import { coinbaseProvider } from "./providers/coinbase";
import { getCombinedQuote } from "./quote";

/**
 * Convert selectedAsset string (from form) to TargetAsset object (for API)
 * This mirrors the frontend's getTargetAssetFromSelectedAsset logic
 */
function getTargetAssetFromSelectedAsset(
  selectedAsset: string,
  selectedNetwork: string,
): TargetAsset {
  const assetName = getAssetSymbol(selectedAsset);

  // Use the selected network instead of base target chain
  return {
    chain: selectedNetwork,
    asset: assetName,
  };
}

export async function getAggregatedOnrampConfig(
  env: any,
  location: { country: string; subdivision?: string; currency: string },
  device: { userAgent: string | null },
): Promise<OnrampConfigResponse> {
  try {
    const coinbaseOptions = await coinbaseProvider.getOnrampOptions(
      env,
      location,
      device,
    );

    const paymentCurrencies = (coinbaseOptions.paymentCurrencies || []).filter(
      (currency) => currency.id === location.currency,
    );
    const purchaseCurrencies = (coinbaseOptions.purchaseCurrencies || []).filter(
      (currency) => currency.symbol === "USDC",
    );

    const isRegionSupported =
      (coinbaseOptions.paymentMethods || []).length > 0 &&
      paymentCurrencies.length > 0;

    const aggregatedOptions = {
      paymentMethods: coinbaseOptions.paymentMethods || [],
      paymentCurrencies,
      purchaseCurrencies,
      isIosDevice: coinbaseOptions.isIosDevice,
      isRegionSupported,
    };

    return aggregatedOptions as OnrampConfigResponse;
  } catch (err) {
    console.error("getAggregatedOnrampConfig error:", {
      error: err,
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
      details: err instanceof Error && 'details' in err ? (err as any).details : undefined,
      location,
    });
    throw new ProviderError("Failed to get aggregated onramp config", err);
  }
}

export async function generateOnrampUrl(
  env: any,
  session: OnrampSessionContext,
  formData: OnrampInitRequest,
  sessionStore?: any, // Optional session store for storing privacy flow info
): Promise<OnrampInitResponse> {
  try {
    const { location, origin } = session;
    const {
      amount,
      paymentMethod,
      recipientAddress,
      selectedAsset,
      selectedNetwork,
      selectedCurrency,
      appFees,
    } = formData;
    
    // Convert selectedAsset from form to TargetAsset object
    // This ensures we use the user's selected asset and network, not the session's default
    const destinationAsset = getTargetAssetFromSelectedAsset(
      selectedAsset,
      selectedNetwork,
    );

    console.log("[INIT] Converted destinationAsset:", destinationAsset);

    const quoteFormData = {
      amount,
      destinationAsset,
      recipientAddress,
      paymentMethod,
      appFees,
    };

    const { swapQuote } = await getCombinedQuote(
      env,
      quoteFormData,
      location.country,
      false,
    );

    const depositAddress = swapQuote.quote.depositAddress;

    // Generate intermediate address for privacy flow
    // This address will receive funds from Coinbase, then route through privacy pool
    const intermediateKeypair = Keypair.generate();
    const intermediateAddress = intermediateKeypair.publicKey.toString();

    // Store privacy flow info in session for later use
    if (sessionStore) {
      sessionStore.set("privacyFlowInfo", {
        intermediateAddress,
        intermediateKeypairSecretKey: Array.from(intermediateKeypair.secretKey), // Store as array for serialization
        depositAddress,
        status: "pending",
        createdAt: Date.now(),
      });
    }

    console.log("[PRIVACY] Generated intermediate address:", intermediateAddress);
    console.log("[PRIVACY] Deposit address (1Click):", depositAddress);

    const callbackParams = new URLSearchParams({
      type: "intents",
      action: "withdraw",
      network: destinationAsset.chain,
      asset: destinationAsset.asset,
      amount: amount,
      recipient: recipientAddress,
      depositAddress,
      intermediateAddress, // Include in callback for privacy flow
    });

    const redirectUrl = `${origin}/onramp/callback?${callbackParams.toString()}`;

    console.log("Generated redirectUrl:", redirectUrl);
    console.log(
      "Using onramp provider:",
      DEFAULT_PROVIDER.name,
      "->",
      DEFAULT_PROVIDER.purchaseAsset,
      "on",
      DEFAULT_PROVIDER.purchaseNetwork,
    );

    // Tell Coinbase to send to intermediate address (not depositAddress directly)
    const { redirectUrl: onrampUrl } = await coinbaseProvider.generateOnrampUrl(
      env,
      {
        amount,
        asset: DEFAULT_PROVIDER.purchaseAsset,
        network: DEFAULT_PROVIDER.purchaseNetwork,
        address: intermediateAddress, // Changed from depositAddress to intermediateAddress
        redirectUrl,
        paymentCurrency: selectedCurrency,
        paymentMethod,
        clientIp: session.clientIp,
      },
    );

    console.log("Final onrampUrl:", onrampUrl);

    return { redirectUrl: onrampUrl };
  } catch (err) {
    throw new ProviderError("Failed to generate onramp URL", err);
  }
}
