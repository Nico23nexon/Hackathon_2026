import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Finding, Rule } from "@firewall/shared";
import { pickRules, writeProperties } from "../src/agents.js";
import { testPath } from "../src/sandbox-layout.js";
import {
  findingsInCompilerOutput,
  forgeBuild,
  forgeTest,
  prepareSandbox,
  removeSandbox,
  type TestOutcome,
} from "./forge-sandbox.js";
import { SAMPLES, type EvalSample } from "./manifest.js";

// Runs both agents on every sample and lets Foundry decide which properties hold.
// found       = weak sample with at least one property test failing in Foundry
// false alarm = clean sample with at least one property test failing in Foundry

const here = dirname(fileURLToPath(import.meta.url));
const ROOT_ENV = join(here, "..", "..", ".env");
const MAX_WRITER_CALLS = 1;
const CONCURRENCY = 5;

interface SampleResult {
  file: string;
  contract: string;
  weak: boolean;
  note: string;
  writerCalls: number;
  findings: Array<Pick<Finding, "id" | "title" | "property">>;
  droppedNotCompiling: string[];
  compiled: boolean;
  tests: TestOutcome[];
  violated: string[];
  rules: Rule[] | null;
  errors: string[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function compilerFeedback(output: string): string {
  return `forge build failed. Fix these compiler errors:\n${output.slice(0, 6000)}`;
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
  const result: SampleResult = {
    file: sample.file,
    contract: sample.contract,
    weak: sample.weak,
    note: sample.note,
    writerCalls: 0,
    findings: [],
    droppedNotCompiling: [],
    compiled: false,
    tests: [],
    violated: [],
    rules: null,
    errors: [],
  };

  let findings: Finding[] = [];
  let feedback: string | undefined;
  let lastBuildOutput = "";
  const t0 = Date.now();

  try {
    while (result.writerCalls < MAX_WRITER_CALLS) {
      result.writerCalls++;
      findings = await writeProperties(source, feedback);
      const dir = prepareSandbox(source, findings);
      try {
        const build = await forgeBuild(dir);
        lastBuildOutput = `${build.stdout}\n${build.stderr}`;
        if (build.code === 0 && !build.timedOut) {
          result.compiled = true;
          break;
        }
        feedback = compilerFeedback(lastBuildOutput);
      } finally {
        removeSandbox(dir);
      }
    }

    if (!result.compiled && findings.length > 0) {
      const broken = new Set(findingsInCompilerOutput(lastBuildOutput, findings));
      result.droppedNotCompiling = findings.filter((f) => broken.has(f.id)).map((f) => f.id);
      findings = findings.filter((f) => !broken.has(f.id));
      if (findings.length > 0 && broken.size > 0) {
        const dir = prepareSandbox(source, findings);
        try {
          const build = await forgeBuild(dir);
          result.compiled = build.code === 0 && !build.timedOut;
        } finally {
          removeSandbox(dir);
        }
      }
      if (!result.compiled) result.errors.push(`tests did not compile after ${result.writerCalls} writer calls`);
    }

    result.findings = findings.map(({ id, title, property }) => ({ id, title, property }));

    // Foundry verdict and rule pick are independent once findings exist.
    const forgeWork = (async () => {
      if (!result.compiled) return;
      const dir = prepareSandbox(source, findings);
      try {
        const { run, outcomes } = await forgeTest(dir, findings);
        if (run.timedOut) result.errors.push("forge test timed out after 60 s");
        result.tests = outcomes;
        result.violated = [...new Set(outcomes.filter((o) => !o.passed).map((o) => o.findingId))];
        for (const f of findings) {
          if (!outcomes.some((o) => o.findingId === f.id)) {
            result.errors.push(`no test result for ${testPath(f.id)}`);
          }
        }
      } finally {
        removeSandbox(dir);
      }
    })();

    const rulesWork = (async () => {
      try {
        result.rules = await pickRules(source, findings);
      } catch (error) {
        result.errors.push(`rule picker: ${errorMessage(error)}`);
      }
    })();

    await Promise.all([forgeWork, rulesWork]);
  } catch (error) {
    result.errors.push(`property writer: ${errorMessage(error)}`);
  }

  console.log(
    `${sample.file}: ${sample.weak ? "weak" : "clean"} props=${result.findings.length} violated=${result.violated.length} errors=${result.errors.length} ms=${Date.now() - t0}`,
  );
  if (result.errors.length > 0) console.error(`  ${result.errors.join(" | ")}`);
  return result;
}

function summarize(results: SampleResult[], model: string, startedAt: string): string {
  const weak = results.filter((r) => r.weak);
  const clean = results.filter((r) => !r.weak);
  const found = weak.filter((r) => r.violated.length > 0);
  const falseAlarms = clean.filter((r) => r.violated.length > 0);
  const notEvaluated = results.filter((r) => !r.compiled);

  const lines = [
    `# Tester evaluation`,
    ``,
    `- started: ${startedAt}`,
    `- model: ${model}`,
    `- verdicts come from Foundry (forge test, fuzz seed fixed); rule picks are the LLM's opinion only`,
    ``,
    `**Weak contracts found: ${found.length} / ${weak.length}**`,
    `**False alarms on clean contracts: ${falseAlarms.length} / ${clean.length}**`,
    `Samples without compiled tests (not evaluated): ${notEvaluated.length}`,
    ``,
    `| sample | label | writer calls | properties | violated (Foundry) | rules picked (LLM) | errors |`,
    `| --- | --- | --- | --- | --- | --- | --- |`,
  ];
  for (const r of results) {
    const rules = r.rules === null ? "error" : r.rules.map((x) => x.type).join(", ") || "none";
    lines.push(
      `| ${r.file} | ${r.weak ? "weak" : "clean"} | ${r.writerCalls} | ${r.findings.length} | ${r.violated.join(", ") || "none"} | ${rules} | ${r.errors.join("; ") || ""} |`,
    );
  }
  lines.push("", "## Violated properties", "");
  for (const r of results) {
    for (const id of r.violated) {
      const f = r.findings.find((x) => x.id === id);
      lines.push(`- ${r.file} (${r.weak ? "weak" : "clean"}): ${id}: ${f?.property ?? ""}`);
    }
  }
  return lines.join("\n") + "\n";
}

if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);
if (!process.env.XAI_API_KEY || !process.env.XAI_MODEL) {
  console.error("XAI_API_KEY and XAI_MODEL must be set (env or repo .env). No results produced.");
  process.exit(1);
}

const startedAt = new Date().toISOString();
console.log(`eval start concurrency=${CONCURRENCY} model=${process.env.XAI_MODEL}`);
const results = await mapPool(SAMPLES, CONCURRENCY, evaluate);
const report = summarize(results, process.env.XAI_MODEL, startedAt);
const outDir = join(here, "results");
mkdirSync(outDir, { recursive: true });
const stamp = startedAt.replace(/[:.]/g, "-");
writeFileSync(join(outDir, `eval-${stamp}.json`), JSON.stringify({ startedAt, model: process.env.XAI_MODEL, results }, null, 2));
writeFileSync(join(outDir, `eval-${stamp}.md`), report);
console.log(`\n${report}`);
console.log(`total ms=${Date.now() - Date.parse(startedAt)}`);
