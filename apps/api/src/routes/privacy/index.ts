import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../..";
import { getPrivacyServiceFromEnv, createPrivacyService, type PrivacyServiceConfig } from "../../services/privacy/factory";
import type { PrivacyPlatform } from "../../services/privacy/types";

const privacy = new Hono<{
  Bindings: Bindings;
}>();

// Schema for transfer initiation
const transferRequestSchema = z.object({
  from: z.string(),
  to: z.string(),
  amount: z.string(),
  tokenMint: z.string().optional(),
  transferType: z.enum(["internal", "external"]).optional().default("internal"),
  platform: z.enum(["shadowwire", "privacy-cash", "auto"]).optional(),
});

// Schema for balance query
const balanceRequestSchema = z.object({
  address: z.string(),
  tokenMint: z.string().optional(),
  platform: z.enum(["shadowwire", "privacy-cash", "auto"]).optional(),
});

// Schema for status check
const statusRequestSchema = z.object({
  transactionSignature: z.string(),
  platform: z.enum(["shadowwire", "privacy-cash", "auto"]).optional(),
});

/**
 * Helper to get privacy service with optional platform override
 */
function getPrivacyService(
  env: Bindings,
  platformOverride?: PrivacyPlatform | "auto",
): ReturnType<typeof getPrivacyServiceFromEnv> {
  if (platformOverride) {
    const network = env.ENVIRONMENT === "development" ? "devnet" : "mainnet";
    const config: PrivacyServiceConfig = {
      platform: platformOverride,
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
  return getPrivacyServiceFromEnv(env);
}

/**
 * POST /privacy/transfer
 * Initiate a private transfer
 */
privacy.post(
  "/transfer",
  zValidator("json", transferRequestSchema),
  async (c) => {
    try {
      const params = c.req.valid("json");

      const privacyService = getPrivacyService(c.env, params.platform);

      const result = await privacyService.initiatePrivateTransfer({
        from: params.from,
        to: params.to,
        amount: params.amount,
        tokenMint: params.tokenMint,
        transferType: params.transferType,
      });

      return c.json({
        success: true,
        transactionSignature: result.transactionSignature,
        status: result.status,
        platform: privacyService.getPlatform(),
      });
    } catch (error) {
      console.error("Privacy transfer error:", error);
      return c.json(
        {
          error: error instanceof Error ? error.message : "Transfer failed",
          details: error instanceof Error && 'details' in error ? (error as any).details : undefined,
        },
        500,
      );
    }
  },
);

/**
 * GET /privacy/balance/:address
 * Get shielded balance for an address
 */
privacy.get(
  "/balance/:address",
  zValidator("param", z.object({ address: z.string() })),
  zValidator("query", z.object({ 
    tokenMint: z.string().optional(),
    platform: z.enum(["shadowwire", "privacy-cash", "auto"]).optional(),
  })),
  async (c) => {
    try {
      const { address } = c.req.valid("param");
      const { tokenMint, platform } = c.req.valid("query");

      const privacyService = getPrivacyService(c.env, platform);

      const balance = await privacyService.getShieldedBalance(
        address,
        tokenMint,
      );

      return c.json({
        success: true,
        balance,
        platform: privacyService.getPlatform(),
      });
    } catch (error) {
      console.error("Privacy balance error:", error);
      return c.json(
        {
          error: error instanceof Error ? error.message : "Balance query failed",
          details: error instanceof Error && 'details' in error ? (error as any).details : undefined,
        },
        500,
      );
    }
  },
);

/**
 * GET /privacy/status/:transactionSignature
 * Check privacy transfer status
 */
privacy.get(
  "/status/:transactionSignature",
  zValidator("param", statusRequestSchema.pick({ transactionSignature: true })),
  zValidator("query", z.object({ 
    platform: z.enum(["shadowwire", "privacy-cash", "auto"]).optional(),
  })),
  async (c) => {
    try {
      const { transactionSignature } = c.req.valid("param");
      const { platform } = c.req.valid("query");

      const privacyService = getPrivacyService(c.env, platform);

      const status = await privacyService.getTransactionStatus(
        transactionSignature,
      );

      return c.json({
        success: true,
        status,
        platform: privacyService.getPlatform(),
      });
    } catch (error) {
      console.error("Privacy status error:", error);
      return c.json(
        {
          error: error instanceof Error ? error.message : "Status check failed",
          details: error instanceof Error && 'details' in error ? (error as any).details : undefined,
        },
        500,
      );
    }
  },
);

/**
 * POST /privacy/deposit
 * Deposit funds into privacy shielded pool
 */
privacy.post(
  "/deposit",
  zValidator("json", z.object({
    from: z.string(),
    amount: z.string(),
    tokenMint: z.string().optional(),
    platform: z.enum(["shadowwire", "privacy-cash", "auto"]).optional(),
  })),
  async (c) => {
    try {
      const params = c.req.valid("json");

      const privacyService = getPrivacyService(c.env, params.platform);

      const result = await privacyService.deposit({
        from: params.from,
        amount: params.amount,
        tokenMint: params.tokenMint,
      });

      return c.json({
        success: true,
        transactionSignature: result.transactionSignature,
        depositAddress: result.depositAddress,
        platform: privacyService.getPlatform(),
      });
    } catch (error) {
      console.error("Privacy deposit error:", error);
      return c.json(
        {
          error: error instanceof Error ? error.message : "Deposit failed",
          details: error instanceof Error && 'details' in error ? (error as any).details : undefined,
        },
        500,
      );
    }
  },
);

/**
 * POST /privacy/withdraw
 * Withdraw funds from privacy shielded pool
 */
privacy.post(
  "/withdraw",
  zValidator("json", z.object({
    from: z.string(),
    to: z.string(),
    amount: z.string(),
    tokenMint: z.string().optional(),
    platform: z.enum(["shadowwire", "privacy-cash", "auto"]).optional(),
  })),
  async (c) => {
    try {
      const params = c.req.valid("json");

      const privacyService = getPrivacyService(c.env, params.platform);

      const result = await privacyService.withdraw({
        from: params.from,
        to: params.to,
        amount: params.amount,
        tokenMint: params.tokenMint,
      });

      return c.json({
        success: true,
        transactionSignature: result.transactionSignature,
        platform: privacyService.getPlatform(),
      });
    } catch (error) {
      console.error("Privacy withdraw error:", error);
      return c.json(
        {
          error: error instanceof Error ? error.message : "Withdraw failed",
          details: error instanceof Error && 'details' in error ? (error as any).details : undefined,
        },
        500,
      );
    }
  },
);

export default privacy;

