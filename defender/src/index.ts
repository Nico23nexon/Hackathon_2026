import { RuleSchema, type Rule } from "@firewall/shared";

export { runTest, type RunTestInput } from "./runner.js";
export {
  TARGET_PATH,
  HARNESS_PATH,
  TARGET_IMPORT,
  HARNESS_IMPORT,
  FINDING_ID_PATTERN,
  testPath,
  testContractName,
} from "./sandbox-layout.js";

export function parseRule(input: unknown): Rule {
  return RuleSchema.parse(input);
}
