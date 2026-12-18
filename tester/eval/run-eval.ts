import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const CONCURRENCY = 2;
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

const TOOLING_PREFIXES = [
  "COMPILE_ERROR",
  "NO_TEST_SOURCE",
  "FORBIDDEN_CHEATCODE",
  "INVALID_FINDING_ID",
  "NO_TESTS_RUN",
  "TIMEOUT",
  "RUNNER_ERROR",
  "UNSUPPORTED_RULE",
];

interface BaselineSignal {
  plainPropertyFailed: boolean;
  rulesPhase: boolean;
}

function isToolingDetail(detail: string | undefined): boolean {
  return detail !== undefined && TOOLING_PREFIXES.some((prefix) => detail.startsWith(prefix));
}

function noteEvent(signal: BaselineSignal, event: ProofEvent): void {
  const plain = /^plain: (\S+) failed\b/.exec(event.message);
  const findingId = plain?.[1];
  if (findingId !== undefined && !findingId.startsWith("normal-")) signal.plainPropertyFailed = true;
  if (event.message.includes("rules picked") || /: picked [A-Z0-9_]+/.test(event.message)) {
    signal.rulesPhase = true;
  }
}

function classify(
  proof: ProofResult,
  signal: BaselineSignal,
): Pick<SampleResult, "found" | "reallyProtected" | "cannotProtect"> {
  if (proof.passed) return { found: true, reallyProtected: true, cannotProtect: false };
  if (proof.detail === "No violation found") {
    return { found: false, reallyProtected: false, cannotProtect: false };
  }
  const propertyFails = proof.testResults.filter((r) => !r.held && !r.findingId.startsWith("normal-"));
  const toolingOnly =
    !signal.rulesPhase &&
    (propertyFails.length === 0 || propertyFails.every((r) => isToolingDetail(r.detail)));
  const found = signal.rulesPhase || (signal.plainPropertyFailed && !toolingOnly);
  return { found, reallyProtected: false, cannotProtect: found && proof.rules.length === 0 };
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
    const signal: BaselineSignal = { plainPropertyFailed: false, rulesPhase: false };
    const onEvent = (event: ProofEvent) => {
      noteEvent(signal, event);
      console.log(`  [${sample.file} +${Date.now() - t0}ms] ${event.message}`);
    };
    const proof = await prove(source, writeProperties, pickRules, { onEvent });
    result.proof = proof;
    const c = classify(proof, signal);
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
  const avgSeconds = results.length === 0
    ? 0
    : Math.round((results.reduce((sum, r) => sum + r.seconds, 0) / results.length) * 10) / 10;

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
    `Average seconds per contract: ${avgSeconds}`,
    ``,
    `| sample | label | s | found | protected | cannot protect | rules | detail |`,
    `| --- | --- | --- | --- | --- | --- | --- | --- |`,
  ];
  for (const r of results) {
    const rawDetail = r.cannotProtect
      ? "cannot protect, fix the code"
      : r.proof?.detail ?? (r.errors.join("; ") || "");
    const detail = rawDetail.replaceAll("|", "/").replace(/\s+/g, " ").slice(0, 80);
    lines.push(
      `| ${r.file} | ${r.weak ? "weak" : "clean"} | ${r.seconds} | ${r.found ? "yes" : "no"} | ${r.reallyProtected ? "yes" : "no"} | ${r.cannotProtect ? "yes" : "no"} | ${r.proof ? ruleList(r.proof.rules) : "—"} | ${detail} |`,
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

const outDir = join(here, "results");
mkdirSync(outDir, { recursive: true });
const progressPath = join(outDir, "in-progress.json");

interface ProgressFile {
  startedAt: string;
  model: string;
  results: SampleResult[];
}

function loadProgress(model: string): ProgressFile | null {
  if (!existsSync(progressPath)) return null;
  const parsed = JSON.parse(readFileSync(progressPath, "utf8")) as ProgressFile;
  if (parsed.model !== model || !Array.isArray(parsed.results)) return null;
  return parsed;
}

const model = process.env.XAI_MODEL;
const resumed = loadProgress(model);
const startedAt = resumed?.startedAt ?? new Date().toISOString();
const done = new Map((resumed?.results ?? []).map((r) => [r.file, r]));
const pending = SAMPLES.filter((s) => !done.has(s.file));
console.log(
  `eval start concurrency=${CONCURRENCY} model=${model} via prove() pending=${pending.length} resumed=${done.size}`,
);

let writeChain = Promise.resolve();
function remember(result: SampleResult): void {
  writeChain = writeChain.then(() => {
    done.set(result.file, result);
    const snapshot: ProgressFile = {
      startedAt,
      model,
      results: SAMPLES.map((s) => done.get(s.file)).filter((r): r is SampleResult => r !== undefined),
    };
    writeFileSync(progressPath, JSON.stringify(snapshot, null, 2));
  });
}

const fresh = await mapPool(pending, CONCURRENCY, async (sample) => {
  const result = await evaluate(sample);
  remember(result);
  await writeChain;
  return result;
});
await writeChain;
for (const result of fresh) done.set(result.file, result);
const results = SAMPLES.map((s) => done.get(s.file)).filter((r): r is SampleResult => r !== undefined);
const report = summarize(results, model, startedAt);
const stamp = startedAt.replace(/[:.]/g, "-");
writeFileSync(
  join(outDir, `eval-${stamp}.json`),
  JSON.stringify({ startedAt, model: process.env.XAI_MODEL, results }, null, 2),
);
writeFileSync(join(outDir, `eval-${stamp}.md`), report);
writeFileSync(join(outDir, "latest.md"), report);
rmSync(progressPath, { force: true });
console.log(`\n${report}`);
console.log(`total ms=${Date.now() - Date.parse(startedAt)}`);
