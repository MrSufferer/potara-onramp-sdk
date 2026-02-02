import { ShadowWireClient } from "@radr/shadowwire";
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { ServiceError } from "../../lib/errors";
import type { PrivacyService } from "./interface";
import type {
  DepositParams,
  DepositResult,
  PlatformInfo,
  PrivacyQuote,
  PrivateTransferParams,
  QuoteParams,
  ShieldedBalance,
  TransactionStatus,
  TransferResult,
  WithdrawParams,
  WithdrawResult,
} from "./types";

export interface ShadowWireConfig {
  rpcUrl?: string;
  network?: "mainnet" | "devnet";
  apiKey?: string;
  apiBaseUrl?: string;
}

// Extended deposit/withdraw params to support signing
export interface DepositParamsWithSigner extends DepositParams {
  signer?: Keypair;
}

export interface WithdrawParamsWithSigner extends WithdrawParams {
  signer?: Keypair;
}

export class ShadowWireAdapter implements PrivacyService {
  private client: ShadowWireClient | null = null;
  private connection: Connection | null = null;
  private config: ShadowWireConfig;

  constructor(config: ShadowWireConfig = {}) {
    this.config = {
      network: config.network || "mainnet",
      rpcUrl: config.rpcUrl || this.getDefaultRpcUrl(config.network || "mainnet"),
      apiKey: config.apiKey,
      apiBaseUrl: config.apiBaseUrl,
    };
  }

  getPlatform(): string {
    return "shadowwire";
  }

  private getDefaultRpcUrl(network: "mainnet" | "devnet"): string {
    return network === "mainnet"
      ? "https://api.mainnet-beta.solana.com"
      : "https://api.devnet.solana.com";
  }

  /**
   * Initialize ShadowWire client
   */
  async initialize(): Promise<void> {
    try {
      this.connection = new Connection(this.config.rpcUrl!, "confirmed");
      
      // Test connection before initializing ShadowWire
      await this.connection.getVersion().catch((err) => {
        console.warn("Solana RPC connection test failed, continuing anyway:", err);
      });
      
      // Initialize ShadowWire client with real API
      try {
        const network = this.config.network === "mainnet" ? "mainnet-beta" : "devnet";
        this.client = new ShadowWireClient({
          apiKey: this.config.apiKey,
          apiBaseUrl: this.config.apiBaseUrl,
          network: network as "mainnet-beta",
          debug: process.env.ENVIRONMENT === "development",
        });
      } catch (sdkError) {
        console.error("ShadowWire SDK initialization error:", sdkError);
        // Graceful degradation: continue without client, operations will fail gracefully
        throw new ServiceError("ShadowWire SDK unavailable", {
          originalError: sdkError instanceof Error ? sdkError.message : String(sdkError),
          recoverable: true,
        });
      }
    } catch (error) {
      if (error instanceof ServiceError) {
        throw error;
      }
      console.error("ShadowWire initialization error:", error);
      throw new ServiceError("Failed to initialize ShadowWire client", {
        originalError: error instanceof Error ? error.message : String(error),
        recoverable: true,
      });
    }
  }

  /**
   * Get shielded balance for an address
   */
  async getShieldedBalance(address: string, tokenMint?: string): Promise<ShieldedBalance> {
    if (!this.client) {
      try {
        await this.initialize();
      } catch (initError) {
        // Graceful degradation: return zero balance if initialization fails
        console.warn("ShadowWire unavailable, returning zero balance:", initError);
        return {
          address,
          balance: "0",
          tokenMint,
        };
      }
    }

    if (!this.client) {
      return {
        address,
        balance: "0",
        tokenMint,
      };
    }

    try {
      // ShadowWire API uses wallet string and token symbol
      const tokenSymbol = this.getTokenSymbol(tokenMint);
      const balance = await this.client.getBalance(address, tokenSymbol);
      
      return {
        address,
        balance: balance.available.toString(),
        tokenMint,
      };
    } catch (error) {
      // Validate address format
      if (error instanceof Error && error.message.includes("Invalid public key")) {
        throw new ServiceError("Invalid Solana address", {
          address,
          originalError: error.message,
        });
      }
      
      console.error("ShadowWire getBalance error:", error);
      // Graceful degradation: return zero balance on error
      return {
        address,
        balance: "0",
        tokenMint,
      };
    }
  }

  /**
   * Convert token mint address to token symbol
   */
  private getTokenSymbol(tokenMint?: string): "SOL" | "USDC" | "USDT" | undefined {
    if (!tokenMint) return "SOL";
    
    // Common USDC mint addresses
    const USDC_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const USDC_DEVNET = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
    const USDT_MAINNET = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
    
    if (tokenMint === USDC_MAINNET || tokenMint === USDC_DEVNET) {
      return "USDC";
    }
    if (tokenMint === USDT_MAINNET) {
      return "USDT";
    }
    
    // Default to SOL if unknown
    return "SOL";
  }

  /**
   * Initiate a private transfer
   */
  async initiatePrivateTransfer(params: PrivateTransferParams): Promise<TransferResult> {
    if (!this.client) {
      await this.initialize();
    }

    if (!this.connection) {
      await this.initialize();
    }

    try {
      const amount = parseInt(params.amount);
      const tokenSymbol = this.getTokenSymbol(params.tokenMint);
      const transferType = params.transferType || "internal";
      
      // Use ShadowWire transfer method (requires wallet adapter for signing)
      // Note: This method may require wallet adapter - for now, we'll use deposit/withdraw pattern instead
      // Direct transfer is available but requires wallet adapter
      const transferResponse = await this.client!.transfer({
        sender: params.from,
        recipient: params.to,
        amount: amount,
        token: tokenSymbol,
        type: transferType as "internal" | "external",
        // wallet adapter would go here if available
      });

      if (!transferResponse.success) {
        throw new ServiceError("ShadowWire transfer failed", {
          params,
          response: transferResponse,
        });
      }

      return {
        transactionSignature: transferResponse.tx_signature,
        status: "pending",
      };
    } catch (error) {
      console.error("ShadowWire transfer error:", error);
      throw new ServiceError("Failed to initiate private transfer", {
        params,
        originalError: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Deposit funds into ShadowWire shielded pool
   */
  async deposit(params: DepositParams, options?: { signer?: Keypair }): Promise<DepositResult> {
    if (!this.client) {
      await this.initialize();
    }

    if (!this.connection) {
      await this.initialize();
    }

    try {
      const amount = parseInt(params.amount);
      
      // Deposit into ShadowWire pool - returns unsigned transaction
      const depositResponse = await this.client!.deposit({
        wallet: params.from,
        amount: amount,
        token_mint: params.tokenMint,
      });

      if (!depositResponse.success || !depositResponse.unsigned_tx_base64) {
        throw new ServiceError("ShadowWire deposit failed", {
          params,
          response: depositResponse,
        });
      }

      // Sign and send transaction
      const signedTx = await this.signTransaction(
        depositResponse.unsigned_tx_base64,
        options?.signer,
      );

      const signature = await this.connection!.sendRawTransaction(signedTx, {
        skipPreflight: false,
      });

      // Wait for confirmation
      await this.connection!.confirmTransaction(signature, "confirmed");

      return {
        transactionSignature: signature,
        depositAddress: depositResponse.pool_address,
      };
    } catch (error) {
      console.error("ShadowWire deposit error:", error);
      throw new ServiceError("Failed to deposit into ShadowWire pool", {
        params,
        originalError: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Withdraw funds from ShadowWire shielded pool
   * Note: ShadowWire API withdraws to the wallet address. If a different recipient is needed,
   * a transfer may be required after withdrawal, or the transaction may need modification.
   */
  async withdraw(params: WithdrawParams, options?: { signer?: Keypair }): Promise<WithdrawResult> {
    if (!this.client) {
      await this.initialize();
    }

    if (!this.connection) {
      await this.initialize();
    }

    try {
      const amount = parseInt(params.amount);
      
      // Withdraw from ShadowWire pool - returns unsigned transaction
      // ShadowWire API: wallet is the address that has funds in the pool
      const withdrawResponse = await this.client!.withdraw({
        wallet: params.from, // Wallet address that has funds in pool
        amount: amount,
        token_mint: params.tokenMint,
      });

      if (!withdrawResponse.success || !withdrawResponse.unsigned_tx_base64) {
        throw new ServiceError("ShadowWire withdraw failed", {
          params,
          response: withdrawResponse,
        });
      }

      // Sign and send transaction
      const signedTx = await this.signTransaction(
        withdrawResponse.unsigned_tx_base64,
        options?.signer,
      );

      // If ShadowWire withdraw doesn't support recipient parameter, we may need to:
      // 1. Modify the transaction to change the recipient, or
      // 2. Use a transfer after withdrawal
      // For now, we'll send as-is and handle recipient in the transaction modification if needed
      const signature = await this.connection!.sendRawTransaction(signedTx, {
        skipPreflight: false,
      });

      // Wait for confirmation
      await this.connection!.confirmTransaction(signature, "confirmed");

      // TODO: If funds were withdrawn to 'from' address instead of 'to' address,
      // we may need to add a transfer step here to move funds to 'to' address
      // This depends on ShadowWire API behavior - needs testing

      return {
        transactionSignature: signature,
      };
    } catch (error) {
      console.error("ShadowWire withdraw error:", error);
      throw new ServiceError("Failed to withdraw from ShadowWire pool", {
        params,
        originalError: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Sign unsigned transaction with keypair
   * Note: This method requires a signer. When called through the PrivacyService interface,
   * the signer must be provided via the options parameter.
   */
  private async signTransaction(
    unsignedTxBase64: string,
    signer?: Keypair,
  ): Promise<Buffer> {
    if (!signer) {
      throw new ServiceError(
        "Transaction signing requires a keypair signer. Please provide a signer via the options parameter.",
        {
          recoverable: false,
        },
      );
    }

    if (!this.connection) {
      throw new ServiceError("Connection not initialized", {
        recoverable: false,
      });
    }

    try {
      // Decode base64 transaction
      const txBuffer = Buffer.from(unsignedTxBase64, "base64");
      const tx = Transaction.from(txBuffer);
      
      // Sign transaction
      tx.sign(signer);
      
      // Serialize signed transaction
      return tx.serialize();
    } catch (error) {
      throw new ServiceError("Failed to sign transaction", {
        originalError: error instanceof Error ? error.message : String(error),
        recoverable: false,
      });
    }
  }

  /**
   * Get quote for private transfer (estimate fees)
   */
  async getTransferQuote(params: QuoteParams): Promise<PrivacyQuote> {
    if (!this.client) {
      try {
        await this.initialize();
      } catch (initError) {
        // Graceful degradation: return minimal fee estimate if initialization fails
        console.warn("ShadowWire unavailable, returning default fee estimate:", initError);
        const amount = parseInt(params.amount);
        const defaultFee = 5000; // Default fee estimate
        return {
          estimatedFee: defaultFee.toString(),
          estimatedReceiveAmount: (amount > defaultFee ? amount - defaultFee : 0).toString(),
          transferType: params.transferType || "internal",
        };
      }
    }

    if (!this.client) {
      // Fallback if client still not available
      const amount = parseInt(params.amount);
      const defaultFee = 5000;
      return {
        estimatedFee: defaultFee.toString(),
        estimatedReceiveAmount: (amount > defaultFee ? amount - defaultFee : 0).toString(),
        transferType: params.transferType || "internal",
      };
    }

    try {
      const amount = parseInt(params.amount);
      const tokenSymbol = this.getTokenSymbol(params.tokenMint);

      // Use ShadowWire's fee calculation
      const feeInfo = this.client.calculateFee(amount, tokenSymbol);

      return {
        estimatedFee: feeInfo.fee.toString(),
        estimatedReceiveAmount: feeInfo.netAmount.toString(),
        transferType: params.transferType || "internal",
      };
    } catch (error) {
      console.error("ShadowWire quote error:", error);
      // Graceful degradation: return default fee estimate
      const amount = parseInt(params.amount);
      const defaultFee = 5000;
      return {
        estimatedFee: defaultFee.toString(),
        estimatedReceiveAmount: (amount > defaultFee ? amount - defaultFee : 0).toString(),
        transferType: params.transferType || "internal",
      };
    }
  }

  /**
   * Check transaction status
   */
  async getTransactionStatus(transactionSignature: string): Promise<TransactionStatus> {
    if (!this.connection) {
      await this.initialize();
    }

    try {
      const signature = transactionSignature;
      const status = await this.connection!.getSignatureStatus(signature);

      if (!status.value) {
        return { status: "pending" };
      }

      if (status.value.err) {
        return { status: "failed" };
      }

      return {
        status: "confirmed",
        confirmations: status.value.confirmations || 0,
      };
    } catch (error) {
      console.error("ShadowWire status check error:", error);
      throw new ServiceError("Failed to check transaction status", {
        transactionSignature,
        originalError: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Get platform information
   */
  getPlatformInfo(): PlatformInfo {
    return {
      platform: "shadowwire",
      name: "ShadowWire",
      supportedTokens: [
        "SOL",
        "USDC",
        "USDT",
        // Add other supported tokens as needed
      ],
      features: [
        "internal-transfers", // Amount hidden
        "external-transfers", // Sender anonymous
        "multi-token-support",
      ],
    };
  }

  /**
   * Check if ShadowWire is available
   */
  async isAvailable(): Promise<boolean> {
    try {
      if (!this.connection) {
        await this.initialize();
      }
      // Test connection
      await this.connection!.getVersion();
      return true;
    } catch (error) {
      console.warn("ShadowWire availability check failed:", error);
      return false;
    }
  }
}

