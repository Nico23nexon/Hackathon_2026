import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Finding, ProofResult } from "@firewall/shared";
import { prove, type ProofEvent } from "../../defender/src/prove.js";
import { pickRules, writeProperties } from "../src/agents.js";

// Real-API prove() gate: SampleBank ×5 must fail without rules, pick NO_REENTRANCY,
// then pass with it; W8 once; clean C1–C4 must stay false-alarm free.

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..", "..");
const ROOT_ENV = join(ROOT, ".env");
process.env.FOUNDRY_FUZZ_RUNS ??= "24";

interface Job {
  label: string;
  path: string;
  expect: "protected" | "clean";
}

const jobs: Job[] = [
  ...Array.from({ length: 5 }, (_, i) => ({
    label: `SampleBank#${i + 1}`,
    path: join(ROOT, "contracts", "src", "SampleBank.sol"),
    expect: "protected" as const,
  })),
  {
    label: "W8UnsafeReentrancyBank",
    path: join(here, "contracts", "W8UnsafeReentrancyBank.sol"),
    expect: "protected",
  },
  {
    label: "C1SimpleBank",
    path: join(here, "contracts", "C1SimpleBank.sol"),
    expect: "clean",
  },
  {
    label: "C2OwnedVault",
    path: join(here, "contracts", "C2OwnedVault.sol"),
    expect: "clean",
  },
  {
    label: "C3CappedBank",
    path: join(here, "contracts", "C3CappedBank.sol"),
    expect: "clean",
  },
  {
    label: "C4SafeEffectsBank",
    path: join(here, "contracts", "C4SafeEffectsBank.sol"),
    expect: "clean",
  },
];

interface RunRow {
  label: string;
  expect: Job["expect"];
  seconds: number;
  passed: boolean | null;
  detail: string;
  rules: string[];
  ok: boolean;
  error?: string;
  proof: ProofResult | null;
  findings: Finding[];
}

function hasNoReentrancy(proof: ProofResult): boolean {
  return proof.rules.some((r) => r.type === "NO_REENTRANCY");
}

function classify(job: Job, proof: ProofResult): { ok: boolean; reason: string } {
  if (job.expect === "protected") {
    const redThenGreen = proof.passed === true && hasNoReentrancy(proof);
    if (!redThenGreen) {
      return {
        ok: false,
        reason: `want passed=true with NO_REENTRANCY; got passed=${proof.passed} rules=${proof.rules.map((r) => r.type).join(",") || "none"} detail=${proof.detail}`,
      };
    }
    return { ok: true, reason: "red without rules, green with NO_REENTRANCY" };
  }
  const clean = proof.detail === "No violation found" && proof.passed === false;
  if (!clean) {
    return {
      ok: false,
      reason: `want No violation found (no false alarm); got passed=${proof.passed} detail=${proof.detail}`,
    };
  }
  return { ok: true, reason: "clean / no false alarm" };
}

function printTestSources(label: string, findings: Finding[]): void {
  if (findings.length === 0) {
    console.log(`TESTSOURCE ${label}: (none captured)`);
    return;
  }
  for (const f of findings) {
    console.log(`--- testSource ${label} / ${f.id} ---`);
    console.log(f.testSource ?? "(missing)");
    console.log(`--- end testSource ${label} / ${f.id} ---`);
  }
}

async function runJob(job: Job): Promise<RunRow> {
  const source = readFileSync(job.path, "utf8");
  const t0 = Date.now();
  let lastFindings: Finding[] = [];
  const capturingWrite = async (src: string, feedback?: string): Promise<Finding[]> => {
    lastFindings = await writeProperties(src, feedback);
    return lastFindings;
  };
  const onEvent = (event: ProofEvent) => {
    console.log(`  [${job.label} +${Date.now() - t0}ms] ${event.message}`);
  };
  try {
    console.log(`start ${job.label}`);
    const proof = await prove(source, capturingWrite, pickRules, { onEvent });
    const { ok, reason } = classify(job, proof);
    const seconds = Math.round((Date.now() - t0) / 1000);
    console.log(`done ${job.label}: ${ok ? "OK" : "FAIL"} ${seconds}s — ${reason}`);
    console.log(
      `RAW ${job.label}: ${JSON.stringify({
        passed: proof.passed,
        attempts: proof.attempts,
        propertiesHold: proof.propertiesHold,
        normalUseWorks: proof.normalUseWorks,
        detail: proof.detail,
        rules: proof.rules,
        testResults: proof.testResults,
        seconds,
      })}`,
    );
    if (!ok) printTestSources(job.label, lastFindings);
    return {
      label: job.label,
      expect: job.expect,
      seconds,
      passed: proof.passed,
      detail: proof.detail ?? "",
      rules: proof.rules.map((r) => r.type),
      ok,
      proof,
      findings: lastFindings,
    };
  } catch (error) {
    const seconds = Math.round((Date.now() - t0) / 1000);
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.log(`done ${job.label}: ERROR ${seconds}s — ${message}`);
    console.log(`RAW ${job.label}: ${JSON.stringify({ error: message, seconds })}`);
    printTestSources(job.label, lastFindings);
    return {
      label: job.label,
      expect: job.expect,
      seconds,
      passed: null,
      detail: "",
      rules: [],
      ok: false,
      error: message,
      proof: null,
      findings: lastFindings,
    };
  }
}

if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);
if (!process.env.XAI_API_KEY || !process.env.XAI_MODEL) {
  console.error("XAI_API_KEY and XAI_MODEL must be set (env or repo .env).");
  process.exit(1);
}

const startedAt = new Date().toISOString();
console.log(`prove-demo start model=${process.env.XAI_MODEL} jobs=${jobs.length}`);

// SampleBank ×5 sequential (stability); others can share a small pool after.
const sampleJobs = jobs.filter((j) => j.label.startsWith("SampleBank"));
const otherJobs = jobs.filter((j) => !j.label.startsWith("SampleBank"));
const rows: RunRow[] = [];
for (const job of sampleJobs) {
  rows.push(await runJob(job));
}
const otherRows = await Promise.all(otherJobs.map((job) => runJob(job)));
rows.push(...otherRows);

const outDir = join(here, "results");
mkdirSync(outDir, { recursive: true });
const stamp = startedAt.replace(/[:.]/g, "-");
const report = [
  `# prove-demo`,
  ``,
  `- started: ${startedAt}`,
  `- model: ${process.env.XAI_MODEL}`,
  ``,
  `| run | expect | s | ok | passed | rules | detail |`,
  `| --- | --- | --- | --- | --- | --- | --- |`,
  ...rows.map(
    (r) =>
      `| ${r.label} | ${r.expect} | ${r.seconds} | ${r.ok ? "yes" : "no"} | ${r.passed} | ${r.rules.join(", ") || "none"} | ${(r.error ?? r.detail).slice(0, 100).replaceAll("|", "/")} |`,
  ),
  ``,
  `SampleBank OK: ${rows.filter((r) => r.label.startsWith("SampleBank") && r.ok).length}/5`,
  `Clean false alarms: ${rows.filter((r) => r.expect === "clean" && !r.ok).length}`,
  `All OK: ${rows.every((r) => r.ok)}`,
  ``,
];

for (const r of rows.filter((row) => !row.ok)) {
  report.push(`## FAIL ${r.label}`, ``);
  for (const f of r.findings) {
    report.push(`### ${f.id}`, ``, "```solidity", f.testSource ?? "(missing)", "```", ``);
  }
}

const reportText = report.join("\n");
writeFileSync(join(outDir, `prove-demo-${stamp}.md`), reportText);
writeFileSync(
  join(outDir, `prove-demo-${stamp}.json`),
  JSON.stringify(
    {
      startedAt,
      model: process.env.XAI_MODEL,
      rows: rows.map(({ findings, ...rest }) => ({
        ...rest,
        findings: findings.map((f) => ({ id: f.id, title: f.title, property: f.property, testSource: f.testSource })),
      })),
    },
    null,
    2,
  ),
);
console.log(`\n${reportText}`);

if (!rows.every((r) => r.ok)) process.exit(1);
