import { z } from "zod";
import { RuleSchema } from "./rule.js";
import { TestResultSchema } from "./test-result.js";

export const ProofResultSchema = z.object({
  passed: z.boolean(),
  attempts: z.number().int().min(0).max(4),
  propertiesHold: z.boolean(),
  normalUseWorks: z.boolean(),
  rules: z.array(RuleSchema),
  testResults: z.array(TestResultSchema),
  detail: z.string().optional(),
});

export type ProofResult = z.infer<typeof ProofResultSchema>;
