import { useEffect, useRef, useState } from "react";
import type { BankBalances } from "./banks.js";
import { DefenderError, createRun, fetchState, subscribeRunEvents } from "./defender-api.js";
import type { DemoRunEvent } from "./run-event.js";

export function useLiveRun(onBalances: (balances: BankBalances) => void): {
  events: DemoRunEvent[];
  running: boolean;
  error: string | null;
  start: () => void;
} {
  const [events, setEvents] = useState<DemoRunEvent[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeStream = useRef<(() => void) | null>(null);
  const abortRun = useRef<AbortController | null>(null);
  const token = useRef(0);
  const onBalancesRef = useRef(onBalances);
  onBalancesRef.current = onBalances;

  useEffect(() => {
    return () => {
      token.current += 1;
      abortRun.current?.abort();
      closeStream.current?.();
    };
  }, []);

  function rememberError(message: string): void {
    setError((current) => current ?? message);
  }

  function start(): void {
    const runToken = token.current + 1;
    token.current = runToken;
    abortRun.current?.abort();
    closeStream.current?.();
    closeStream.current = null;

    const controller = new AbortController();
    abortRun.current = controller;
    setEvents([]);
    setError(null);
    setRunning(true);

    void fetchState(controller.signal)
      .then((balances) => {
        if (token.current !== runToken) return;
        onBalancesRef.current(balances);
      })
      .catch(() => {
        // Keep the last on-screen balances if refresh fails; the run still starts.
      });

    void createRun(controller.signal)
      .then((runId) => {
        if (token.current !== runToken) return;
        closeStream.current = subscribeRunEvents(runId, {
          onEvent(event) {
            if (token.current !== runToken) return;
            setEvents((current) => [...current, event]);
          },
          onStreamError(message) {
            if (token.current !== runToken) return;
            rememberError(message);
            setRunning(false);
          },
          onDone() {
            if (token.current !== runToken) return;
            setRunning(false);
          },
        });
      })
      .catch((caught: unknown) => {
        if (token.current !== runToken || controller.signal.aborted) return;
        const message =
          caught instanceof DefenderError ? caught.message : "Cannot reach the defender server.";
        rememberError(message);
        setRunning(false);
      });
  }

  return { events, running, error, start };
}
