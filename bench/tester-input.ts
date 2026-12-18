import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Tester input is only the submitted contract source.
 * case.json and the reference *.t.sol stay out of writeProperties, pickRules, and prove.
 */
export function loadTesterSource(caseDir: string): string {
  const solFiles = readdirSync(caseDir).filter((name) => name.endsWith(".sol") && !name.endsWith(".t.sol"));
  if (solFiles.length !== 1) {
    throw new Error(`${caseDir}: expected one contract .sol, found ${solFiles.length}`);
  }
  const contractName = solFiles[0]!;
  if (contractName === "case.json" || contractName.endsWith(".t.sol")) {
    throw new Error(`${caseDir}: refused non-contract tester input ${contractName}`);
  }
  const contractPath = join(caseDir, contractName);
  // Guarantee: tester input is this contract file only.
  const source = readFileSync(contractPath, "utf8");
  if (source.includes('"hasBug"') || source.includes("case.json") || source.includes(".t.sol")) {
    throw new Error(`${caseDir}: contract source looks mixed with case metadata or a reference test`);
  }
  return source;
}
