import { RuleSchema, type Rule } from "@firewall/shared";

// Foundation stub. Owner D implements the Foundry runner, proof loop, and server.
export function parseRule(input: unknown): Rule {
  return RuleSchema.parse(input);
}
