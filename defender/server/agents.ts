import type { Finding, Rule } from "@firewall/shared";
import { sampleBankFindings } from "../src/fixtures.js";
import type { PickRules, WriteProperties } from "../src/prove.js";

// MOCK: stand-in agents until tester/ (owner A) merges the Grok agents.
export const mockWriteProperties: WriteProperties = async (): Promise<Finding[]> => {
  return sampleBankFindings;
};

export const mockPickRules: PickRules = async (): Promise<Rule[]> => {
  return [{ type: "NO_REENTRANCY" }];
};
