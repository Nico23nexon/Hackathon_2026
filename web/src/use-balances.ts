import { useCallback, useEffect, useState } from "react";
import type { BankBalances } from "./banks.js";
import { DefenderError, fetchState } from "./defender-api.js";

export function useBalances(): {
  balances: BankBalances;
  loading: boolean;
  error: string | null;
  clearError: () => void;
} {
  const [balances, setBalances] = useState<BankBalances>({
    unprotectedWei: null,
    protectedWei: null,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void fetchState(controller.signal)
      .then((next) => {
        setBalances(next);
        setError(null);
        setLoading(false);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          caught instanceof DefenderError ? caught.message : "Cannot reach the defender server.";
        setError(message);
        setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return { balances, loading, error, clearError };
}
