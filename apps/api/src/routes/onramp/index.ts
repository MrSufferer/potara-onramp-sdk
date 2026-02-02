import { zValidator } from "@hono/zod-validator";
import {
  onrampConfigRequestSchema,
  onrampInitRequestSchema,
  onrampQuoteRequestSchema,
} from "@potara/onramp-types";
import { Hono } from "hono";
import { Session } from "hono-sessions";
import type { Bindings } from "../..";
import {
  OnrampSessionContext,
  onrampSessionDataMiddleware,
} from "../../middleware/onramp-session";
import { SessionData } from "../../middleware/sessions";
import {
  generateOnrampUrl,
  getAggregatedOnrampConfig,
} from "../../services/onramp/aggregator";
import { getCombinedQuote } from "../../services/onramp/quote";
import { processPrivacyFlow, type PrivacyFlowInfo } from "../../services/onramp/privacy-handler";

const onramp = new Hono<{
  Bindings: Bindings;
  Variables: {
    session: Session<SessionData>;
    session_key_rotation: boolean;
    onrampContext: OnrampSessionContext;
  };
}>();

onramp.post(
  "/config",
  zValidator("json", onrampConfigRequestSchema),
  async (c) => {
    try {
      let country = c.req.header("cf-ipcountry");
      let subdivision = c.req.header("cf-region-code");
      const userAgent = c.req.header("user-agent");
      const origin = c.req.header("origin");
      const clientIp =
        c.req.header("cf-connecting-ip") || c.req.header("x-forwarded-for");
      const { targetAsset, currency } = c.req.valid("json");
      const session = c.get("session");

      if (!origin) {
        return c.json({ error: "Origin header not found" }, 400);
      }

      // Fallback for local development (when Cloudflare headers are not present)
      // This works regardless of ENVIRONMENT setting to allow testing production config locally
      if (!country) {
        country = "US";
        subdivision = "IL";
      }

      if (!country) {
        return c.json({ error: "Could not determine location" }, 400);
      }

      const sessionData: Partial<SessionData> = {
        location: { country, subdivision: subdivision ?? undefined },
        targetAsset,
        origin,
        device: { userAgent: userAgent ?? null },
        clientIp,
      };

      for (const [key, value] of Object.entries(sessionData)) {
        session.set(key as keyof SessionData, value);
      }

      const config = await getAggregatedOnrampConfig(
        c.env,
        { country, subdivision: subdivision ?? undefined, currency },
        { userAgent: userAgent ?? null },
      );

      console.log("Onramp config response:", {
        region: { country, subdivision, currency },
        isRegionSupported: config.isRegionSupported,
        paymentMethodsCount: config.paymentMethods?.length ?? 0,
        paymentCurrenciesCount: config.paymentCurrencies?.length ?? 0,
      });

      return c.json(config);
    } catch (error) {
      console.error("Config endpoint error:", {
        error,
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
        details: error instanceof Error && 'details' in error ? (error as any).details : undefined,
        status: error instanceof Error && 'status' in error ? (error as any).status : undefined,
      });
      throw error; // Re-throw to let the global error handler catch it
    }
  },
);

onramp.post(
  "/init",
  onrampSessionDataMiddleware,
  zValidator("json", onrampInitRequestSchema),
  async (c) => {
    const onrampContext = c.var.onrampContext;
    if (
      !onrampContext.location ||
      !onrampContext.targetAsset ||
      !onrampContext.origin
    ) {
      return c.json({ error: "Incomplete session data" }, 400);
    }
    const formData = c.req.valid("json");
    const session = c.get("session");
    const result = await generateOnrampUrl(
      c.env,
      onrampContext as OnrampSessionContext,
      formData,
      session, // Pass session store for privacy flow info
    );
    return c.json(result);
  },
);

onramp.post(
  "/quote",
  onrampSessionDataMiddleware,
  zValidator("json", onrampQuoteRequestSchema),
  async (c) => {
    const { location } = c.var.onrampContext;
    if (!location) {
      return c.json({ error: "Location not found in session" }, 400);
    }
    const formData = c.req.valid("json");
    const quote = await getCombinedQuote(c.env, formData, location.country);
    return c.json(quote);
  },
);

// Privacy flow processing endpoint
onramp.post(
  "/privacy/process",
  async (c) => {
    try {
      const session = c.get("session");
      if (!session) {
        return c.json({ error: "Session not found" }, 400);
      }

      const privacyFlowInfo = session.get("privacyFlowInfo") as PrivacyFlowInfo | undefined;
      if (!privacyFlowInfo) {
        return c.json({ error: "Privacy flow info not found in session" }, 400);
      }

      const { amount } = await c.req.json().catch(() => ({}));
      if (!amount) {
        return c.json({ error: "Amount is required" }, 400);
      }

      // Process privacy flow
      const updatedFlowInfo = await processPrivacyFlow(
        c.env,
        privacyFlowInfo,
        amount,
      );

      // Update session
      session.set("privacyFlowInfo", updatedFlowInfo);

      return c.json({
        status: updatedFlowInfo.status,
        depositSignature: updatedFlowInfo.depositSignature,
        withdrawalSignature: updatedFlowInfo.withdrawalSignature,
        poolAddress: updatedFlowInfo.poolAddress,
        error: updatedFlowInfo.error,
      });
    } catch (error) {
      console.error("Privacy flow processing error:", error);
      return c.json(
        {
          error: "Failed to process privacy flow",
          message: error instanceof Error ? error.message : String(error),
        },
        500,
      );
    }
  },
);

export default onramp;
