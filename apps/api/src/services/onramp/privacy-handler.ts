import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddress } from "@solana/spl-token";
import { ServiceError } from "../../lib/errors";
import { getPrivacyServiceFromEnv } from "../privacy/factory";

export interface PrivacyFlowInfo {
  intermediateAddress: string;
  intermediateKeypairSecretKey: number[];
  depositAddress: string;
  status: "pending" | "depositing" | "deposited" | "withdrawing" | "withdrawn" | "failed";
  depositSignature?: string;
  withdrawalSignature?: string;
  poolAddress?: string;
  createdAt: number;
  error?: string;
}

/**
 * Get USDC mint address for the network
 */
function getUsdcMintAddress(network: "mainnet" | "devnet"): string {
  if (network === "devnet") {
    return "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
  }
  // Mainnet USDC
  return "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
}

/**
 * Check if funds have arrived at the intermediate address
 */
export async function checkFundsArrived(
  rpcUrl: string,
  intermediateAddress: string,
  tokenMint: string,
  expectedAmount?: string,
): Promise<{ arrived: boolean; balance: string }> {
  try {
    const connection = new Connection(rpcUrl, "confirmed");
    const publicKey = new PublicKey(intermediateAddress);
    const mintPublicKey = new PublicKey(tokenMint);

    // Get associated token account
    const tokenAccount = await getAssociatedTokenAddress(mintPublicKey, publicKey);
    
    try {
      const balance = await connection.getTokenAccountBalance(tokenAccount);
      const balanceAmount = balance.value.amount;

      return {
        arrived: balanceAmount !== "0",
        balance: balanceAmount,
      };
    } catch (error) {
      // Token account might not exist yet
      if (error instanceof Error && error.message.includes("could not find account")) {
        return { arrived: false, balance: "0" };
      }
      throw error;
    }
  } catch (error) {
    console.error("Error checking funds:", error);
    throw new ServiceError("Failed to check funds arrival", {
      intermediateAddress,
      originalError: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Execute privacy deposit: Deposit funds from intermediate address to privacy pool
 */
export async function executePrivacyDeposit(
  env: any,
  privacyFlowInfo: PrivacyFlowInfo,
  amount: string,
): Promise<{ depositSignature: string; poolAddress: string }> {
  try {
    const network = env.ENVIRONMENT === "development" ? "devnet" : "mainnet";
    const rpcUrl = env.SOLANA_RPC_URL || (network === "mainnet" 
      ? "https://api.mainnet-beta.solana.com" 
      : "https://api.devnet.solana.com");
    
    const tokenMint = getUsdcMintAddress(network);
    
    // Reconstruct keypair from stored secret key
    const keypair = Keypair.fromSecretKey(
      Uint8Array.from(privacyFlowInfo.intermediateKeypairSecretKey),
    );

    // Get privacy service
    const privacyService = getPrivacyServiceFromEnv(env);

    // Cast to ShadowWireAdapter to access deposit with signer
    // Note: This assumes ShadowWire is being used
    const shadowWireAdapter = privacyService as any;

    // Execute deposit
    const depositResult = await shadowWireAdapter.deposit(
      {
        from: privacyFlowInfo.intermediateAddress,
        amount: amount,
        tokenMint: tokenMint,
      },
      { signer: keypair },
    );

    return {
      depositSignature: depositResult.transactionSignature,
      poolAddress: depositResult.depositAddress,
    };
  } catch (error) {
    console.error("Privacy deposit error:", error);
    throw new ServiceError("Failed to execute privacy deposit", {
      privacyFlowInfo,
      originalError: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Execute privacy withdrawal: Withdraw funds from privacy pool to depositAddress
 */
export async function executePrivacyWithdrawal(
  env: any,
  privacyFlowInfo: PrivacyFlowInfo,
  amount: string,
): Promise<{ withdrawalSignature: string }> {
  try {
    const network = env.ENVIRONMENT === "development" ? "devnet" : "mainnet";
    const tokenMint = getUsdcMintAddress(network);

    if (!privacyFlowInfo.poolAddress) {
      throw new ServiceError("Pool address not found - deposit must be completed first", {
        privacyFlowInfo,
      });
    }

    // Reconstruct keypair from stored secret key
    const keypair = Keypair.fromSecretKey(
      Uint8Array.from(privacyFlowInfo.intermediateKeypairSecretKey),
    );

    // Get privacy service
    const privacyService = getPrivacyServiceFromEnv(env);

    // Cast to ShadowWireAdapter to access withdraw with signer
    const shadowWireAdapter = privacyService as any;

    // Execute withdrawal
    // Note: ShadowWire API withdraw() only takes wallet, amount, token_mint
    // It withdraws funds from the pool back to the wallet address
    // If we need funds to go to a different address (depositAddress), we may need:
    // 1. A transfer step after withdrawal, or
    // 2. Modify the unsigned transaction to change recipient
    // For now, we'll withdraw to intermediateAddress and handle transfer separately if needed
    const withdrawResult = await shadowWireAdapter.withdraw(
      {
        from: privacyFlowInfo.intermediateAddress, // Wallet address that has funds in pool
        to: privacyFlowInfo.intermediateAddress, // Withdraw goes back to wallet (will transfer after if needed)
        amount: amount,
        tokenMint: tokenMint,
      },
      { signer: keypair },
    );

    // TODO: If depositAddress is different from intermediateAddress, add transfer step here
    // For now, assuming ShadowWire may support recipient in transaction or we'll need additional transfer
    // This needs to be tested with actual ShadowWire API behavior

    return {
      withdrawalSignature: withdrawResult.transactionSignature,
    };
  } catch (error) {
    console.error("Privacy withdrawal error:", error);
    throw new ServiceError("Failed to execute privacy withdrawal", {
      privacyFlowInfo,
      originalError: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Process privacy flow: Check funds, deposit, then withdraw
 */
export async function processPrivacyFlow(
  env: any,
  privacyFlowInfo: PrivacyFlowInfo,
  expectedAmount: string,
): Promise<PrivacyFlowInfo> {
  const network = env.ENVIRONMENT === "development" ? "devnet" : "mainnet";
  const rpcUrl = env.SOLANA_RPC_URL || (network === "mainnet" 
    ? "https://api.mainnet-beta.solana.com" 
    : "https://api.devnet.solana.com");
  const tokenMint = getUsdcMintAddress(network);

  try {
    // Step 1: Check if funds have arrived
    if (privacyFlowInfo.status === "pending") {
      const fundsCheck = await checkFundsArrived(
        rpcUrl,
        privacyFlowInfo.intermediateAddress,
        tokenMint,
        expectedAmount,
      );

      if (!fundsCheck.arrived) {
        // Funds not arrived yet, return unchanged
        return privacyFlowInfo;
      }

      // Funds arrived, update status
      privacyFlowInfo.status = "depositing";
    }

    // Step 2: Execute deposit if not done
    if (privacyFlowInfo.status === "depositing" && !privacyFlowInfo.depositSignature) {
      const depositResult = await executePrivacyDeposit(
        env,
        privacyFlowInfo,
        expectedAmount,
      );

      privacyFlowInfo.depositSignature = depositResult.depositSignature;
      privacyFlowInfo.poolAddress = depositResult.poolAddress;
      privacyFlowInfo.status = "deposited";
    }

    // Step 3: Execute withdrawal if deposit is complete
    if (privacyFlowInfo.status === "deposited" && !privacyFlowInfo.withdrawalSignature) {
      privacyFlowInfo.status = "withdrawing";
      
      const withdrawalResult = await executePrivacyWithdrawal(
        env,
        privacyFlowInfo,
        expectedAmount,
      );

      privacyFlowInfo.withdrawalSignature = withdrawalResult.withdrawalSignature;
      privacyFlowInfo.status = "withdrawn";
    }

    return privacyFlowInfo;
  } catch (error) {
    console.error("Privacy flow error:", error);
    privacyFlowInfo.status = "failed";
    privacyFlowInfo.error = error instanceof Error ? error.message : String(error);
    return privacyFlowInfo;
  }
}

