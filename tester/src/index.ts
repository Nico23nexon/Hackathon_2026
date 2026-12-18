import { FindingSchema, type Finding } from "@firewall/shared";

// Foundation stub. Owner A implements both Grok agents: property writer and rule picker.
export function parseFinding(input: unknown): Finding {
  return FindingSchema.parse(input);
}
