import type { RunEvent } from "@firewall/shared";
import type { DemoStepId } from "./steps.js";

/**
 * RunEvent plus the optional progress step owner D is adding to shared/.
 * Until that lands, web keeps the field locally from the SSE payload.
 */
export type DemoRunEvent = RunEvent & {
  step?: DemoStepId;
};
