import type { PrivacyService } from "./interface";
import { PrivacyCashAdapter, type PrivacyCashConfig } from "./privacy-cash";
import { ShadowWireAdapter, type ShadowWireConfig } from "./shadowwire";
import type { PrivacyPlatform } from "./types";

export type PrivacyPlatformSelection = PrivacyPlatform | "auto";

export interface PrivacyServiceConfig {
  platform?: PrivacyPlatformSelection;
  shadowwire?: ShadowWireConfig;
  privacyCash?: PrivacyCashConfig;
}

/**
 * Fallback Privacy Service that tries multiple platforms
 */
class FallbackPrivacyService implements PrivacyService {
  private platforms: PrivacyService[];
  private lastUsedPlatform: PrivacyService | null = null;

  constructor(platforms: PrivacyService[]) {
    this.platforms = platforms;
  }

  getPlatform(): string {
    return this.lastUsedPlatform?.getPlatform() || "fallback";
  }

  async getShieldedBalance(address: string, tokenMint?: string) {
    return this.tryPlatforms((platform) =>
      platform.getShieldedBalance(address, tokenMint),
    );
  }

  async initiatePrivateTransfer(params: any) {
    return this.tryPlatforms((platform) =>
      platform.initiatePrivateTransfer(params),
    );
  }

  async deposit(params: any) {
    return this.tryPlatforms((platform) => platform.deposit(params));
  }

  async withdraw(params: any) {
    return this.tryPlatforms((platform) => platform.withdraw(params));
  }

  async getTransferQuote(params: any) {
    return this.tryPlatforms((platform) => platform.getTransferQuote(params));
  }

  async getTransactionStatus(signature: string) {
    return this.tryPlatforms((platform) =>
      platform.getTransactionStatus(signature),
    );
  }

  getPlatformInfo() {
    // Return info from first available platform
    for (const platform of this.platforms) {
      try {
        return platform.getPlatformInfo();
      } catch {
        continue;
      }
    }
    return {
      platform: "fallback" as PrivacyPlatform,
      name: "Fallback",
      supportedTokens: [],
      features: [],
    };
  }

  async isAvailable(): Promise<boolean> {
    // Check if any platform is available
    for (const platform of this.platforms) {
      try {
        if (await platform.isAvailable()) {
          return true;
        }
      } catch {
        continue;
      }
    }
    return false;
  }

  private async tryPlatforms<T>(
    operation: (platform: PrivacyService) => Promise<T>,
  ): Promise<T> {
    const errors: Error[] = [];

    for (const platform of this.platforms) {
      try {
        // Check if platform is available
        const available = await platform.isAvailable().catch(() => false);
        if (!available) {
          console.warn(
            `Platform ${platform.getPlatform()} is not available, trying next...`,
          );
          continue;
        }

        const result = await operation(platform);
        this.lastUsedPlatform = platform;
        return result;
      } catch (error) {
        const errorMsg =
          error instanceof Error ? error.message : String(error);
        console.warn(
          `Platform ${platform.getPlatform()} failed: ${errorMsg}`,
        );
        errors.push(error instanceof Error ? error : new Error(String(error)));

        // Continue to next platform
        continue;
      }
    }

    // All platforms failed
    throw new Error(
      `All privacy platforms failed. Errors: ${errors.map((e) => e.message).join(", ")}`,
    );
  }
}

/**
 * Factory for creating privacy service instances
 */
export function createPrivacyService(
  config: PrivacyServiceConfig,
): PrivacyService {
  const platform = config.platform || "auto";

  // Explicit platform selection
  if (platform === "shadowwire") {
    return new ShadowWireAdapter(config.shadowwire);
  }

  if (platform === "privacy-cash") {
    return new PrivacyCashAdapter(config.privacyCash);
  }

  // Auto mode: create fallback service with both platforms
  const platforms: PrivacyService[] = [];

  // Add ShadowWire as primary
  try {
    platforms.push(new ShadowWireAdapter(config.shadowwire));
  } catch (error) {
    console.warn("Failed to create ShadowWire adapter:", error);
  }

  // Add Privacy-Cash as fallback
  try {
    platforms.push(new PrivacyCashAdapter(config.privacyCash));
  } catch (error) {
    console.warn("Failed to create Privacy-Cash adapter:", error);
  }

  if (platforms.length === 0) {
    throw new Error("No privacy platforms available");
  }

  if (platforms.length === 1) {
    return platforms[0];
  }

  return new FallbackPrivacyService(platforms);
}

/**
 * Get privacy service from environment configuration
 */
export function getPrivacyServiceFromEnv(env: {
  PRIVACY_PLATFORM?: string;
  SOLANA_RPC_URL?: string;
  ENVIRONMENT?: string;
  PRIVACY_CASH_PROGRAM_ID?: string;
}): PrivacyService {
  const network = env.ENVIRONMENT === "development" ? "devnet" : "mainnet";

  const config: PrivacyServiceConfig = {
    platform: (env.PRIVACY_PLATFORM as PrivacyPlatformSelection) || "auto",
    shadowwire: {
      network,
      rpcUrl: env.SOLANA_RPC_URL,
    },
    privacyCash: {
      network,
      rpcUrl: env.SOLANA_RPC_URL,
      programId: env.PRIVACY_CASH_PROGRAM_ID,
    },
  };

  return createPrivacyService(config);
}

