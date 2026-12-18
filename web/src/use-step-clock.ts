import { useEffect, useState } from "react";
import type { DemoStepId } from "./steps.js";

/** Elapsed whole seconds for the active progress step. Resets when the step changes. */
export function useStepClock(active: DemoStepId | null): number {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (active === null) {
      setSeconds(0);
      return;
    }
    setSeconds(0);
    const started = Date.now();
    const handle = window.setInterval(() => {
      setSeconds(Math.floor((Date.now() - started) / 1000));
    }, 250);
    return () => window.clearInterval(handle);
  }, [active]);

  return seconds;
}
