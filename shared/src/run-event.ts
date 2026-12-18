import { z } from "zod";
import { RULE_TYPES } from "./rule.js";

const txHash = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "txHash must be 0x plus 64 hex chars");
const weiAmount = z.string().regex(/^[0-9]+$/, "balanceWei must be a decimal integer string");

export const RunEventSchema = z.object({
  runId: z.string().min(1),
  time: z.string().datetime(),
  agent: z.enum(["tester", "defender", "system", "web"]),
  status: z.enum(["idle", "running", "passed", "failed", "blocked", "drained"]),
  message: z.string(),
  txHash: txHash.optional(),
  ruleType: z.enum(RULE_TYPES).optional(),
  balanceWei: weiAmount.optional(),
  target: z.enum(["unprotected", "protected"]).optional(),
});

export type RunEvent = z.infer<typeof RunEventSchema>;
