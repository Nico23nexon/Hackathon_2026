import { useEffect, useState } from "react";
import type { RunEvent } from "@firewall/shared";
import { MOCK_EVENTS } from "./mock-events.js";

const STEP_MS = 1100;

export function useMockRun(): {
  events: RunEvent[];
  playing: boolean;
  start: () => void;
} {
  const [events, setEvents] = useState<RunEvent[]>(MOCK_EVENTS);
  const [cursor, setCursor] = useState(MOCK_EVENTS.length);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const next = MOCK_EVENTS[cursor];
    if (!next) {
      setPlaying(false);
      return;
    }
    const handle = window.setTimeout(() => {
      setEvents((current) => [...current, next]);
      setCursor((value) => value + 1);
    }, STEP_MS);
    return () => window.clearTimeout(handle);
  }, [playing, cursor]);

  function start(): void {
    setEvents([]);
    setCursor(0);
    setPlaying(true);
  }

  return { events, playing, start };
}
