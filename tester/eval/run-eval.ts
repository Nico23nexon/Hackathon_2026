import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ProofResult, Rule } from "@firewall/shared";
import { prove, type ProofEvent } from "../../defender/src/prove.js";
import { pickRules, writeProperties } from "../src/agents.js";
import { SAMPLES, type EvalSample } from "./manifest.js";

// Runs D's prove() (plain baseline + protected attempts) for every sample.
// found            = unprotected run showed a real property violation
// really protected = prove().passed (properties hold AND normal use works under rules)
// cannot protect   = weakness found but no fitting rule (empty rules / W5)

const here = dirname(fileURLToPath(import.meta.url));
const ROOT_ENV = join(here, "..", "..", ".env");
const CONCURRENCY = 6;
process.env.FOUNDRY_FUZZ_RUNS ??= "24";

interface SampleResult {
  file: string;
  contract: string;
  weak: boolean;
  note: string;
  cannotProtectExpected: boolean;
  found: boolean;
  reallyProtected: boolean;
  cannotProtect: boolean;
  proof: ProofResult | null;
  seconds: number;
  errors: string[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function classify(proof: ProofResult, sample: EvalSample): Pick<SampleResult, "found" | "reallyProtected" | "cannotProtect"> {
  const reallyProtected = proof.passed;
  const noViolation = proof.detail === "No violation found";
  const found = reallyProtected || (!noViolation && (proof.attempts > 0 || proof.propertiesHold === false));
  const cannotProtect =
    found &&
    !reallyProtected &&
    (sample.cannotProtect === true || proof.rules.length === 0);
  return { found, reallyProtected, cannotProtect };
}

async function mapPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

async function evaluate(sample: EvalSample): Promise<SampleResult> {
  const source = readFileSync(join(here, "contracts", sample.file), "utf8");
  const t0 = Date.now();
  const result: SampleResult = {
    file: sample.file,
    contract: sample.contract,
    weak: sample.weak,
    note: sample.note,
    cannotProtectExpected: sample.cannotProtect === true,
    found: false,
    reallyProtected: false,
    cannotProtect: false,
    proof: null,
    seconds: 0,
    errors: [],
  };

  try {
    console.log(`start ${sample.file}`);
    const onEvent = (event: ProofEvent) => {
      console.log(`  [${sample.file} +${Date.now() - t0}ms] ${event.message}`);
    };
    const proof = await prove(source, writeProperties, pickRules, { onEvent });
    result.proof = proof;
    const c = classify(proof, sample);
    result.found = c.found;
    result.reallyProtected = c.reallyProtected;
    result.cannotProtect = c.cannotProtect;
  } catch (error) {
    result.errors.push(errorMessage(error));
  }

  result.seconds = Math.round((Date.now() - t0) / 1000);
  const verdict = result.errors.length > 0
    ? "error"
    : result.cannotProtect
      ? "cannot-protect"
      : result.reallyProtected
        ? "protected"
        : result.found
          ? "found-unprotected"
          : "not-found";
  console.log(
    `${sample.file}: ${sample.weak ? "weak" : "clean"} ${verdict} ${result.seconds}s` +
      (result.errors.length > 0 ? ` errors=${result.errors.length}` : ""),
  );
  if (result.errors.length > 0) console.error(`  ${result.errors.join(" | ")}`);
  return result;
}

function ruleList(rules: Rule[]): string {
  return rules.map((r) => r.type).join(", ") || "none";
}

function summarize(results: SampleResult[], model: string, startedAt: string): string {
  const weak = results.filter((r) => r.weak);
  const clean = results.filter((r) => !r.weak);
  const found = weak.filter((r) => r.found);
  const reallyProtected = weak.filter((r) => r.reallyProtected);
  const cannotProtect = weak.filter((r) => r.cannotProtect);
  const falseAlarms = clean.filter((r) => r.found);
  const cleanOk = clean.filter((r) => !r.found && r.errors.length === 0);

  const lines = [
    `# Tester evaluation (via defender prove())`,
    ``,
    `- started: ${startedAt}`,
    `- model: ${model}`,
    `- found = unprotected property violation; really protected = prove().passed; cannot protect = found but no fitting rule`,
    ``,
    `**Weak contracts found: ${found.length} / ${weak.length}**`,
    `**Really protected: ${reallyProtected.length} / ${weak.length}**`,
    `**Cannot protect (fix the code): ${cannotProtect.length}**`,
    `**False alarms on clean contracts: ${falseAlarms.length} / ${clean.length}**`,
    `Clean without alarm: ${cleanOk.length} / ${clean.length}`,
    ``,
    `| sample | label | s | found | protected | cannot protect | rules | detail |`,
    `| --- | --- | --- | --- | --- | --- | --- | --- |`,
  ];
  for (const r of results) {
    const detail = r.cannotProtect
      ? "cannot protect, fix the code"
      : r.proof?.detail?.slice(0, 80) ?? r.errors.join("; ") ?? "";
    lines.push(
      `| ${r.file} | ${r.weak ? "weak" : "clean"} | ${r.seconds} | ${r.found ? "yes" : "no"} | ${r.reallyProtected ? "yes" : "no"} | ${r.cannotProtect ? "yes" : "no"} | ${r.proof ? ruleList(r.proof.rules) : "—"} | ${detail.replaceAll("|", "/")} |`,
    );
  }
  lines.push("", "## Per sample", "");
  for (const r of results) {
    const status = r.cannotProtect
      ? "cannot protect, fix the code"
      : r.reallyProtected
        ? "pass (protected)"
        : r.found
          ? r.weak
            ? "pass (found, not protected)"
            : "fail (false alarm)"
          : r.weak
            ? "fail (missed)"
            : "pass (clean)";
    lines.push(`- ${r.file} — ${r.seconds}s — ${status}`);
  }
  return lines.join("\n") + "\n";
}

if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);
if (!process.env.XAI_API_KEY || !process.env.XAI_MODEL) {
  console.error("XAI_API_KEY and XAI_MODEL must be set (env or repo .env). No results produced.");
  process.exit(1);
}

const startedAt = new Date().toISOString();
console.log(`eval start concurrency=${CONCURRENCY} model=${process.env.XAI_MODEL} via prove()`);
const results = await mapPool(SAMPLES, CONCURRENCY, evaluate);
const report = summarize(results, process.env.XAI_MODEL, startedAt);
const outDir = join(here, "results");
mkdirSync(outDir, { recursive: true });
const stamp = startedAt.replace(/[:.]/g, "-");
writeFileSync(
  join(outDir, `eval-${stamp}.json`),
  JSON.stringify({ startedAt, model: process.env.XAI_MODEL, results }, null, 2),
);
writeFileSync(join(outDir, `eval-${stamp}.md`), report);
writeFileSync(join(outDir, "latest.md"), report);
console.log(`\n${report}`);
console.log(`total ms=${Date.now() - Date.parse(startedAt)}`);
