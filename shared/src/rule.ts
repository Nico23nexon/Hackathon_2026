import { z } from "zod";
import { MAX_UINT256_DECIMAL, MAX_WINDOW_SECONDS } from "./limits.js";

const weiAmount = z
  .string()
  .regex(/^[0-9]+$/, "wei amount must be a decimal integer string")
  .refine(
    (value) => {
      try {
        return BigInt(value) <= BigInt(MAX_UINT256_DECIMAL);
      } catch {
        return false;
      }
    },
    { message: "wei amount must fit in uint256" },
  );
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "address must be 0x plus 40 hex chars");
const selector = z.string().regex(/^0x[0-9a-fA-F]{8}$/, "selector must be 0x plus 8 hex chars");

export const NoReentrancyRuleSchema = z.object({
  type: z.literal("NO_REENTRANCY"),
});

export const MaxOutflowPerTxRuleSchema = z.object({
  type: z.literal("MAX_OUTFLOW_PER_TX"),
  maxWei: weiAmount,
});

export const MaxOutflowPerWindowRuleSchema = z.object({
  type: z.literal("MAX_OUTFLOW_PER_WINDOW"),
  maxWei: weiAmount,
  windowSeconds: z.number().int().positive().max(MAX_WINDOW_SECONDS),
});

export const CallerOutflowLimitRuleSchema = z.object({
  type: z.literal("CALLER_OUTFLOW_LIMIT"),
});

export const RestrictedFunctionRuleSchema = z.object({
  type: z.literal("RESTRICTED_FUNCTION"),
  selector,
  allowed: z.array(address).min(1),
});

export const RuleSchema = z.discriminatedUnion("type", [
  NoReentrancyRuleSchema,
  MaxOutflowPerTxRuleSchema,
  MaxOutflowPerWindowRuleSchema,
  CallerOutflowLimitRuleSchema,
  RestrictedFunctionRuleSchema,
]);

export const RULE_TYPES = [
  "NO_REENTRANCY",
  "MAX_OUTFLOW_PER_TX",
  "MAX_OUTFLOW_PER_WINDOW",
  "CALLER_OUTFLOW_LIMIT",
  "RESTRICTED_FUNCTION",
] as const;

export type Rule = z.infer<typeof RuleSchema>;
export type RuleType = Rule["type"];
