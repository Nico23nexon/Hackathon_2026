import { z } from "zod";

const weiAmount = z.string().regex(/^[0-9]+$/, "wei amount must be a decimal integer string");
const selector = z.string().regex(/^0x[0-9a-fA-F]{8}$/, "selector must be 4-byte hex");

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
  windowSeconds: z.number().int().positive(),
});

export const CallerOutflowLimitRuleSchema = z.object({
  type: z.literal("CALLER_OUTFLOW_LIMIT"),
  maxWei: weiAmount,
});

export const RestrictedFunctionRuleSchema = z.object({
  type: z.literal("RESTRICTED_FUNCTION"),
  selector,
});

export const RuleSchema = z.discriminatedUnion("type", [
  NoReentrancyRuleSchema,
  MaxOutflowPerTxRuleSchema,
  MaxOutflowPerWindowRuleSchema,
  CallerOutflowLimitRuleSchema,
  RestrictedFunctionRuleSchema,
]);

export type Rule = z.infer<typeof RuleSchema>;
export type RuleType = Rule["type"];
