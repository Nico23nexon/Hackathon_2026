import { z } from "zod";

export const FindingSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  property: z.string().min(1),
  testSource: z.string().optional(),
});

export type Finding = z.infer<typeof FindingSchema>;
