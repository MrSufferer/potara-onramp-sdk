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

/**
 * Common interface for all privacy service implementations
 * This abstraction allows switching between different privacy platforms
 * (ShadowWire, Privacy-Cash, etc.) without changing calling code.
 */
export interface PrivacyService {
  /**
   * Get the platform identifier
   */
  getPlatform(): string;

  /**
   * Get shielded balance for an address
   * @param address - Solana public key address
   * @param tokenMint - Optional token mint address (defaults to SOL)
   * @returns Shielded balance information
   */
  getShieldedBalance(
    address: string,
    tokenMint?: string,
  ): Promise<ShieldedBalance>;

  /**
   * Initiate a private transfer
   * @param params - Transfer parameters
   * @returns Transaction signature and status
   */
  initiatePrivateTransfer(
    params: PrivateTransferParams,
  ): Promise<TransferResult>;

  /**
   * Deposit funds into privacy pool
   * @param params - Deposit parameters
   * @returns Transaction signature and deposit address
   */
  deposit(params: DepositParams): Promise<DepositResult>;

  /**
   * Withdraw funds from privacy pool
   * @param params - Withdraw parameters
   * @returns Transaction signature
   */
  withdraw(params: WithdrawParams): Promise<WithdrawResult>;

  /**
   * Get quote for private transfer (estimate fees)
   * @param params - Quote parameters
   * @returns Estimated fees and receive amount
   */
  getTransferQuote(params: QuoteParams): Promise<PrivacyQuote>;

  /**
   * Check transaction status
   * @param signature - Transaction signature
   * @returns Transaction status and confirmations
   */
  getTransactionStatus(signature: string): Promise<TransactionStatus>;

  /**
   * Get platform information
   * @returns Platform metadata
   */
  getPlatformInfo(): PlatformInfo;

  /**
   * Check if the platform is available/healthy
   * @returns True if platform is available
   */
  isAvailable(): Promise<boolean>;
}

