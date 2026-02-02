import type { PrivacyTransferStatus } from "@/state/atoms";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8787/api";

export interface PrivacyTransferParams {
  from: string;
  to: string;
  amount: string;
  tokenMint?: string;
  transferType?: "internal" | "external";
}

export interface PrivacyBalanceResponse {
  success: boolean;
  balance: {
    address: string;
    balance: string;
    tokenMint?: string;
  };
}

export interface PrivacyTransferResponse {
  success: boolean;
  transactionSignature: string;
  status: "pending" | "confirmed";
}

export interface PrivacyStatusResponse {
  success: boolean;
  status: {
    status: "pending" | "confirmed" | "failed";
    confirmations?: number;
  };
}

/**
 * Client for interacting with privacy API endpoints
 */
export class PrivacyClient {
  private baseUrl: string;

  constructor(baseUrl: string = API_BASE_URL) {
    this.baseUrl = baseUrl;
  }

  /**
   * Initiate a private transfer
   */
  async initiateTransfer(params: PrivacyTransferParams): Promise<PrivacyTransferResponse> {
    try {
      const response = await fetch(`${this.baseUrl}/privacy/transfer`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(params),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `Transfer failed: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error("Privacy transfer error:", error);
      throw error;
    }
  }

  /**
   * Get shielded balance for an address
   */
  async getBalance(address: string, tokenMint?: string): Promise<PrivacyBalanceResponse> {
    try {
      const url = new URL(`${this.baseUrl}/privacy/balance/${address}`);
      if (tokenMint) {
        url.searchParams.set("tokenMint", tokenMint);
      }

      const response = await fetch(url.toString(), {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `Balance query failed: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error("Privacy balance error:", error);
      // Graceful degradation: return zero balance on error
      return {
        success: false,
        balance: {
          address,
          balance: "0",
          tokenMint,
        },
      };
    }
  }

  /**
   * Check transaction status
   */
  async getStatus(transactionSignature: string): Promise<PrivacyStatusResponse> {
    try {
      const response = await fetch(
        `${this.baseUrl}/privacy/status/${transactionSignature}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
          },
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `Status check failed: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error("Privacy status error:", error);
      // Graceful degradation: return pending status on error
      return {
        success: false,
        status: {
          status: "pending",
        },
      };
    }
  }

  /**
   * Poll transaction status until confirmed or failed
   */
  async pollStatus(
    transactionSignature: string,
    options: {
      interval?: number;
      maxAttempts?: number;
      onStatusChange?: (status: PrivacyTransferStatus) => void;
    } = {},
  ): Promise<PrivacyTransferStatus> {
    const { interval = 2000, maxAttempts = 30, onStatusChange } = options;
    let attempts = 0;

    while (attempts < maxAttempts) {
      try {
        const response = await this.getStatus(transactionSignature);
        
        if (response.success && response.status) {
          const status: PrivacyTransferStatus = {
            transactionSignature,
            status: response.status.status,
            confirmations: response.status.confirmations,
          };

          if (onStatusChange) {
            onStatusChange(status);
          }

          if (response.status.status === "confirmed" || response.status.status === "failed") {
            return status;
          }
        }

        attempts++;
        await new Promise((resolve) => setTimeout(resolve, interval));
      } catch (error) {
        console.error("Error polling privacy status:", error);
        attempts++;
        await new Promise((resolve) => setTimeout(resolve, interval));
      }
    }

    // Timeout - return pending status
    return {
      transactionSignature,
      status: "pending",
    };
  }
}

// Singleton instance
let privacyClientInstance: PrivacyClient | null = null;

export function getPrivacyClient(): PrivacyClient {
  if (!privacyClientInstance) {
    privacyClientInstance = new PrivacyClient();
  }
  return privacyClientInstance;
}


