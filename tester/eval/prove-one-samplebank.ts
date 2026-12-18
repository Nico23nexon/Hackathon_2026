import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prove } from "../../defender/src/prove.js";
import { pickRules, writeProperties } from "../src/agents.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const envPath = join(root, ".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);
process.env.FOUNDRY_FUZZ_RUNS ??= "24";

const source = readFileSync(join(root, "contracts", "src", "SampleBank.sol"), "utf8");
const t0 = Date.now();
const proof = await prove(source, writeProperties, pickRules, {
  onEvent: (e) => console.log(`  +${Date.now() - t0}ms ${e.message}`),
});
console.log("RAW", JSON.stringify(proof, null, 2));
console.log("seconds", Math.round((Date.now() - t0) / 1000));
if (!proof.passed || !proof.rules.some((r) => r.type === "NO_REENTRANCY")) {
  process.exit(1);
}
