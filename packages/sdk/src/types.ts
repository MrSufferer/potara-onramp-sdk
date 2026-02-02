import type { PrivacyConfig, TargetAsset } from "@potara/onramp-types";

export interface OneClickFee {
  recipient: string;
  fee: number;
}

/**
 * Configuration for the PotaraOnramp SDK.
 */
export interface PotaraOnrampConfig {
  /**
   * The target asset and chain for the onramp process.
   * This specifies what the user is trying to acquire.
   */
  targetAsset?: TargetAsset;

  /**
   * appFees to be applied to the onramp process.
   */
  appFees?: OneClickFee[];

  /**
   * URL to render in popup, helpful for local dev + testing
   */
  popupUrl?: string;

  /**
   * Optional callback invoked when the popup window signals it's ready.
   */
  onPopupReady?: () => void;

  /**
   * Optional callback invoked when the popup window is closed, either by the user or programmatically.
   */
  onPopupClose?: () => void;

  /**
   * Privacy configuration for private transfers on Solana.
   * When enabled, funds will be transferred privately using the specified privacy platform.
   */
  privacy?: PrivacyConfig;
}
