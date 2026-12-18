import { z } from "zod";

export const TestResultSchema = z.object({
  findingId: z.string().min(1),
  property: z.string().min(1),
  held: z.boolean(),
  runs: z.number().int().nonnegative(),
  detail: z.string().optional(),
});

export type TestResult = z.infer<typeof TestResultSchema>;
