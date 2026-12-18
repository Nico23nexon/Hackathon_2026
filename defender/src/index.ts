import { RuleSchema, type Rule } from "@firewall/shared";

// Foundation stub. Owner B implements the defender agent, proof loop, and server.
export function parseRule(input: unknown): Rule {
  return RuleSchema.parse(input);
}
