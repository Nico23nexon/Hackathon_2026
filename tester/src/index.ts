import { FindingSchema, type Finding } from "@firewall/shared";

// Foundation stub. Owner A implements the tester agent and Foundry runner.
export function parseFinding(input: unknown): Finding {
  return FindingSchema.parse(input);
}
