import { z } from "zod";
import { RULE_TYPES } from "./rule.js";

const txHash = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "txHash must be 0x plus 64 hex chars");
const weiAmount = z.string().regex(/^[0-9]+$/, "balanceWei must be a decimal integer string");

export const RUN_STEPS = [
  "read_contract",
  "write_test",
  "find_bug",
  "pick_rule",
  "prove",
  "live_attack",
] as const;

export type RunStep = (typeof RUN_STEPS)[number];

const RawRunEventSchema = z.object({
  runId: z.string().min(1),
  time: z.string().datetime(),
  agent: z.enum(["tester", "defender", "system", "web"]),
  status: z.enum(["idle", "running", "passed", "failed", "blocked", "drained"]),
  message: z.string(),
  step: z.enum(RUN_STEPS).optional(),
  txHash: txHash.optional(),
  ruleType: z.enum(RULE_TYPES).optional(),
  balanceWei: weiAmount.optional(),
  target: z.enum(["unprotected", "protected"]).optional(),
});

// Keep `step?: RunStep` without `| undefined` so exactOptionalPropertyTypes callers in web/ remain compatible.
export type RunEvent = Omit<z.infer<typeof RawRunEventSchema>, "step"> & {
  step?: RunStep;
};

export const RunEventSchema: z.ZodType<RunEvent, z.ZodTypeDef, z.input<typeof RawRunEventSchema>> =
  RawRunEventSchema as unknown as z.ZodType<RunEvent, z.ZodTypeDef, z.input<typeof RawRunEventSchema>>;
