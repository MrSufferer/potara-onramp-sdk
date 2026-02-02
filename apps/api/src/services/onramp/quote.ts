import { ProviderError, ServiceError } from "../../lib/errors";
import {
  fetch1ClickSupportedTokens,
  find1ClickAsset,
  requestSwapQuote,
  type QuoteRequestParams,
} from "../../lib/one-click-api";
import { OneClickClient } from "../../lib/one-click-client";
import { coinbaseProvider } from "./providers/coinbase";
import { getPrivacyServiceFromEnv } from "../privacy/factory";

const ONE_CLICK_REFERRAL_ID = "potaraio.near";

export async function getCombinedQuote(
  env: any,
  formData: any,
  country: string,
  dryRun = true,
) {
  const { amount, destinationAsset, recipientAddress, paymentMethod, appFees: inputAppFees } =
    formData;
  let appFees = inputAppFees ?? [];

  const oneClickClient = new OneClickClient(env.INTENTS_API_KEY);

  // 1. Get Onramp Quote
  const onrampQuoteParams = {
    purchase_amount: amount,
    purchase_currency: "usdc",
    purchase_network: "solana", // Changed from "base" to "solana"
    payment_currency: "USD",
    payment_method: paymentMethod,
    country: country,
  };

  const onrampQuote = await coinbaseProvider.getOnrampQuote(
    env,
    onrampQuoteParams,
  );

  // 2. Get 1-Click Swap Quote
  if (!destinationAsset.asset || !destinationAsset.chain) {
    throw new ServiceError("Onramp target asset or chain is not defined.");
  }
  const supportedTokens = await fetch1ClickSupportedTokens(oneClickClient);
  const originAsset1Click = find1ClickAsset(
    supportedTokens,
    onrampQuoteParams.purchase_currency,
    onrampQuoteParams.purchase_network,
  );
  const destinationAsset1Click = find1ClickAsset(
    supportedTokens,
    destinationAsset.asset as string,
    destinationAsset.chain as string,
  );

  if (!originAsset1Click || !destinationAsset1Click) {
    throw new ServiceError("Could not find required assets for the quote.");
  }

  const amountInSmallestUnit = BigInt(
    Math.floor(
      parseFloat(onrampQuote.purchase_amount.value) *
        10 ** originAsset1Click.decimals,
    ),
  ).toString();

  const quoteDeadline = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  // Default preview addresses by blockchain type
  const defaultRecipientAddresses: Record<string, string> = {
    near: "preview.near",
    btc: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", // Bitcoin P2PKH format
    xrp: "rN7n7otQDd6FczFgLdSqtcsAUxDkw6fzRH", // XRP address format
    zec: "t1ZQ5NzfZxWp4m3q8c4fGFtfiHkvk1s9dJt", // Zcash transparent address format
    tron: "TRjE1H8dxypKM1NZRdysbs9wo7huR4bdNz", // TRON address format
    sol: "So11111111111111111111111111111111111111112", // Solana address format
  };
  
  // Default for EVM and other address-based chains
  const defaultEVMAddress = "0x0000000000000000000000000000000000000000";
  
  // Determine default preview address based on blockchain type
  const blockchainLower = destinationAsset1Click.blockchain.toLowerCase();
  const defaultAddress = defaultRecipientAddresses[blockchainLower] || defaultEVMAddress;
  const recipientForPreview = recipientAddress || defaultAddress;

  // Adding potara fee to the appFees array
  if (process.env.POTARA_FEE_RECIPIENT && process.env.POTARA_FEE_AMOUNT) {
    if (!Array.isArray(appFees)) {
      appFees = [];
    }
    appFees.push({ recipient: process.env.POTARA_FEE_RECIPIENT, fee: parseInt(process.env.POTARA_FEE_AMOUNT, 10)});
  }
  else {
    console.log("API: No potara fee in environment variables");
  }

  const swapQuoteParams: QuoteRequestParams = {
    originAsset: originAsset1Click.assetId,
    destinationAsset: destinationAsset1Click.assetId,
    amount: amountInSmallestUnit,
    recipient: recipientForPreview,
    refundTo: env.REFUND_ADDRESS,
    refundType: "INTENTS",
    depositType: "ORIGIN_CHAIN",
    recipientType: "DESTINATION_CHAIN",
    swapType: "EXACT_INPUT",
    slippageTolerance: 100,
    deadline: quoteDeadline,
    dry: dryRun,
    referral: ONE_CLICK_REFERRAL_ID,
    appFees,
  };

  // 2. Get Privacy Transfer Quote (MOVED HERE - before swap)
  // Calculate privacy fees first so we can account for them in swap amount
  let privacyQuote = null;
  let privacyFee = 0;
  let privacyPlatform: string | undefined;
  
  // Only attempt privacy quote if on Solana network
  if (onrampQuoteParams.purchase_network === "solana" || onrampQuoteParams.purchase_network === "sol") {
    try {
      const privacyService = getPrivacyServiceFromEnv(env);
      privacyPlatform = privacyService.getPlatform();

      // Get privacy transfer quote for the amount after onramp
      // Include both deposit and withdrawal fees
      const privacyTransferAmount = amountInSmallestUnit;
      privacyQuote = await privacyService.getTransferQuote({
        amount: privacyTransferAmount,
        tokenMint: originAsset1Click.contractAddress, // USDC mint address on Solana
        transferType: "internal", // Amount hidden via ZK proofs
      });

      privacyFee = parseFloat(privacyQuote.estimatedFee) / 10 ** originAsset1Click.decimals;
    } catch (error) {
      console.warn("Failed to get privacy quote, continuing without privacy fees:", error);
      // Continue without privacy quote - graceful degradation
      // Privacy is optional, so we don't fail the entire quote
    }
  }

  // 3. Get 1-Click Swap Quote (after privacy, using amount after privacy fees if applicable)
  // Note: For now, we use the full amount. Privacy fees are deducted during the flow.
  // In the future, we could adjust the swap amount here if needed.
  const swapQuote = await requestSwapQuote(oneClickClient, swapQuoteParams);

  // 4. Combine Quotes
  let swapFee = 0;
  if (onrampQuote.payment_subtotal?.value && swapQuote.quote.amountOutUsd) {
    const amountIn = parseFloat(onrampQuote.payment_subtotal.value);
    const amountOut = parseFloat(swapQuote.quote.amountOutUsd);
    swapFee = Math.max(0, amountIn - amountOut);
  }
  const networkFee = parseFloat(onrampQuote.network_fee.value);
  const providerFee = parseFloat(onrampQuote.coinbase_fee.value);
  const totalFee = networkFee + providerFee + swapFee + privacyFee;

  return {
    swapQuote,
    onrampQuote,
    privacyQuote: privacyQuote ? { ...privacyQuote, platform: privacyPlatform } : null,
    fees: {
      maxSlippage: `${swapQuote.quoteRequest.slippageTolerance / 100}%`,
      networkFee: networkFee.toFixed(2),
      providerFee: providerFee.toFixed(2),
      swapFee: swapFee.toFixed(2),
      privacyFee: privacyFee.toFixed(2),
      potaraFee: "0.00",
      totalFee: totalFee.toFixed(2),
    },
    estimatedReceiveAmount: swapQuote.quote.amountOutFormatted,
  };
}
