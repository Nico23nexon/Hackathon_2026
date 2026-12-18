import { z } from "zod";

export const RunEventSchema = z.object({
  runId: z.string().min(1),
  time: z.string().datetime(),
  agent: z.enum(["tester", "defender", "system", "web"]),
  status: z.string().min(1),
  message: z.string(),
});

export type RunEvent = z.infer<typeof RunEventSchema>;
