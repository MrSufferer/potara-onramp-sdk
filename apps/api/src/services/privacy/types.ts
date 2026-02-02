/**
 * Common types for privacy service abstraction
 */

export type PrivacyPlatform = "shadowwire" | "privacy-cash";

export interface ShieldedBalance {
  address: string;
  balance: string;
  tokenMint?: string;
}

export interface PrivateTransferParams {
  from: string; // Public key as string
  to: string; // Public key as string
  amount: string; // Amount in smallest unit
  tokenMint?: string; // Optional token mint address (defaults to SOL)
  transferType?: "internal" | "external"; // internal = amount hidden, external = sender anonymous
}

export interface DepositParams {
  from: string;
  amount: string;
  tokenMint?: string;
}

export interface WithdrawParams {
  from: string;
  to: string;
  amount: string;
  tokenMint?: string;
}

export interface TransferResult {
  transactionSignature: string;
  status: "pending" | "confirmed";
}

export interface DepositResult {
  transactionSignature: string;
  depositAddress: string;
}

export interface WithdrawResult {
  transactionSignature: string;
}

export interface QuoteParams {
  amount: string;
  tokenMint?: string;
  transferType?: "internal" | "external";
}

export interface PrivacyQuote {
  estimatedFee: string;
  estimatedReceiveAmount: string;
  transferType: "internal" | "external";
}

export interface TransactionStatus {
  status: "pending" | "confirmed" | "failed";
  confirmations?: number;
}

export interface PlatformInfo {
  platform: PrivacyPlatform;
  name: string;
  version?: string;
  supportedTokens: string[];
  features: string[];
}

