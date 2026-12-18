import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Finding, Rule } from "@firewall/shared";
import { sampleBankFindings } from "../src/fixtures.js";
import type { PickRules, WriteProperties } from "../src/prove.js";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const TESTER_ENTRY_URL = pathToFileURL(join(REPO_ROOT, "tester", "src", "index.ts")).href;

// MOCK: stand-in fallback used only when tester/ does not yet export writeProperties & pickRules.
export const mockWriteProperties: WriteProperties = async (): Promise<Finding[]> => {
  return sampleBankFindings;
};

export const mockPickRules: PickRules = async (): Promise<Rule[]> => {
  return [{ type: "NO_REENTRANCY" }];
};

export async function loadServerAgents(): Promise<{
  writeProperties: WriteProperties;
  pickRules: PickRules;
  isMock: boolean;
}> {
  if (process.env.DEFENDER_MOCK_AGENTS === "1") {
    return { writeProperties: mockWriteProperties, pickRules: mockPickRules, isMock: true };
  }
  try {
    const mod = (await import(TESTER_ENTRY_URL)) as {
      writeProperties?: unknown;
      pickRules?: unknown;
    };
    if (typeof mod.writeProperties === "function" && typeof mod.pickRules === "function") {
      return {
        writeProperties: mod.writeProperties as WriteProperties,
        pickRules: mod.pickRules as PickRules,
        isMock: false,
      };
    }
  } catch {
    // Fall back to MOCK agents if tester/ entry fails to load.
  }
  return { writeProperties: mockWriteProperties, pickRules: mockPickRules, isMock: true };
}
