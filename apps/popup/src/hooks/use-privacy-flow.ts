import { POTARA_API_URL } from "@/config";
import { useState, useEffect, useRef } from "react";

const API_BASE_URL = import.meta.env.DEV ? "" : POTARA_API_URL;

export interface PrivacyFlowStatus {
  status: "pending" | "depositing" | "deposited" | "withdrawing" | "withdrawn" | "failed";
  depositSignature?: string;
  withdrawalSignature?: string;
  poolAddress?: string;
  error?: string;
}

export function usePrivacyFlow(amount: string, enabled: boolean = true) {
  const [privacyStatus, setPrivacyStatus] = useState<PrivacyFlowStatus | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollingTimerRef = useRef<NodeJS.Timeout | undefined>(undefined);

  const processPrivacyFlow = async () => {
    if (!enabled || !amount) {
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const response = await fetch(`${API_BASE_URL}/api/onramp/privacy/process`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include", // Include cookies for session
        body: JSON.stringify({ amount }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(errorData.error || `HTTP ${response.status}`);
      }

      const data = await response.json();
      setPrivacyStatus(data);

      // If not completed, continue polling
      if (data.status !== "withdrawn" && data.status !== "failed") {
        pollingTimerRef.current = setTimeout(() => {
          void processPrivacyFlow();
        }, 5000); // Poll every 5 seconds
      } else {
        setIsProcessing(false);
      }
    } catch (err) {
      console.error("Privacy flow processing error:", err);
      setError(err instanceof Error ? err.message : "Unknown error");
      setIsProcessing(false);
      
      // Retry after delay if not a fatal error
      if (enabled) {
        pollingTimerRef.current = setTimeout(() => {
          void processPrivacyFlow();
        }, 10000); // Retry after 10 seconds
      }
    }
  };

  useEffect(() => {
    if (enabled && amount) {
      void processPrivacyFlow();
    }

    return () => {
      if (pollingTimerRef.current) {
        clearTimeout(pollingTimerRef.current);
      }
    };
  }, [enabled, amount]);

  return {
    privacyStatus,
    isProcessing,
    error,
    isComplete: privacyStatus?.status === "withdrawn",
    isFailed: privacyStatus?.status === "failed",
  };
}

