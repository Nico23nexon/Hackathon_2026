import {
  FindingSchema,
  ProofResultSchema,
  RuleSchema,
  type Finding,
  type ProofResult,
  type Rule,
  type RunEvent,
  type TestResult,
} from "@firewall/shared";
import { runTest } from "./runner.js";

export type WriteProperties = (source: string, feedback?: string) => Promise<Finding[]>;
export type PickRules = (source: string, findings: Finding[], feedback?: string) => Promise<Rule[]>;
export type ProofEvent = Omit<RunEvent, "runId" | "time">;

export interface ProveOptions {
  normalFindings?: Finding[];
  onEvent?: (event: ProofEvent) => void;
}

const MAX_ATTEMPTS = 4;
const TEST_FIX_PREFIXES = ["COMPILE_ERROR", "NO_TEST_SOURCE", "FORBIDDEN_CHEATCODE", "INVALID_FINDING_ID"];

function isNormalFinding(finding: Finding): boolean {
  return finding.id.startsWith("normal-");
}

function mergeFindings(primary: Finding[], extraNormals: Finding[]): Finding[] {
  if (extraNormals.length === 0) return primary;
  const seen = new Set(primary.map((f) => f.id));
  const merged = [...primary];
  for (const normal of extraNormals) {
    if (!seen.has(normal.id)) {
      seen.add(normal.id);
      merged.push(normal);
    }
  }
  return merged;
}

function findTestProblems(findings: Finding[]): string | undefined {
  const properties = findings.filter((f) => !isNormalFinding(f));
  if (properties.length === 0) {
    return "At least one non-normal property finding is required.";
  }
  const missingSource = findings.filter((f) => !f.testSource || f.testSource.trim() === "");
  if (missingSource.length > 0) {
    return `Missing testSource for finding(s): ${missingSource.map((f) => f.id).join(", ")}`;
  }
  return undefined;
}

function needsTestRewrite(results: TestResult[]): boolean {
  return results.some(
    (r) => !r.held && r.detail !== undefined && TEST_FIX_PREFIXES.some((p) => r.detail!.startsWith(p)),
  );
}

function formatFeedback(findings: Finding[], results: TestResult[], propertiesHold: boolean, normalUseWorks: boolean): string {
  const lines: string[] = [];
  if (!propertiesHold) lines.push("One or more safety properties failed behind the firewall.");
  if (!normalUseWorks) lines.push("One or more normal-use checks were blocked or failed behind the firewall.");
  for (let i = 0; i < findings.length; i++) {
    const f = findings[i]!;
    const r = results[i]!;
    if (!r.held) {
      const kind = isNormalFinding(f) ? "normal-use" : "property";
      lines.push(`${kind} ${f.id} (${f.property}) failed: ${r.detail ?? "failed"}`);
    }
  }
  return lines.join("\n");
}

/**
 * Runs the plain baseline and up to 4 protected proof attempts against FirewallProxy.
 * Passing requires every property and every normal-use check to hold under the picked rules.
 */
export async function prove(
  source: string,
  writeProperties: WriteProperties,
  pickRules: PickRules,
  options?: ProveOptions,
): Promise<ProofResult> {
  const emit = options?.onEvent ?? (() => {});
  const extraNormals =
    options?.normalFindings !== undefined ? FindingSchema.array().parse(options.normalFindings) : [];

  let findings = FindingSchema.array().parse(await writeProperties(source));
  emit({ agent: "tester", status: "passed", message: `${findings.length} finding(s) received` });

  let baselineRan = false;
  let lastRules: Rule[] = [];
  let lastResults: TestResult[] = [];
  let lastPropertiesHold = false;
  let lastNormalUseWorks = false;
  let feedback: string | undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const allFindings = mergeFindings(findings, extraNormals);
    const problem = findTestProblems(allFindings);
    if (problem !== undefined) {
      feedback = problem;
      lastPropertiesHold = false;
      lastNormalUseWorks = false;
      emit({ agent: "defender", status: "failed", message: `attempt ${attempt}: ${problem}` });
      if (attempt < MAX_ATTEMPTS) {
        findings = FindingSchema.array().parse(await writeProperties(source, feedback));
      }
      continue;
    }

    const properties = allFindings.filter((f) => !isNormalFinding(f));
    const normals = allFindings.filter((f) => isNormalFinding(f));

    if (!baselineRan) {
      baselineRan = true;
      for (const prop of properties) {
        const base = await runTest({
          source,
          testSource: prop.testSource!,
          findingId: prop.id,
          property: prop.property,
        });
        emit({
          agent: "defender",
          target: "unprotected",
          status: base.held ? "passed" : "failed",
          message: `plain: ${prop.id} ${base.held ? "held" : "failed"} (${base.runs} runs)`,
        });
      }
    }

    const rules = RuleSchema.array().parse(await pickRules(source, allFindings, feedback));
    lastRules = rules;

    if (rules.length === 0) {
      emit({ agent: "tester", status: "running", message: `attempt ${attempt}: 0 rules picked` });
    } else {
      for (const rule of rules) {
        emit({
          agent: "tester",
          status: "running",
          ruleType: rule.type,
          message: `attempt ${attempt}: picked ${rule.type}`,
        });
      }
    }

    const results = await Promise.all(
      allFindings.map((f) =>
        runTest({
          source,
          testSource: f.testSource!,
          findingId: f.id,
          property: f.property,
          rules,
        }),
      ),
    );
    lastResults = results;

    for (let i = 0; i < allFindings.length; i++) {
      const f = allFindings[i]!;
      const r = results[i]!;
      emit({
        agent: "defender",
        target: "protected",
        ...(rules[0] !== undefined ? { ruleType: rules[0].type } : {}),
        status: r.held ? "passed" : "failed",
        message: `attempt ${attempt}: ${f.id} ${r.held ? "held" : "failed"} (${r.runs} runs)`,
      });
    }

    const propResults = results.slice(0, allFindings.length).filter((_, i) => !isNormalFinding(allFindings[i]!));
    const normalResults = results.slice(0, allFindings.length).filter((_, i) => isNormalFinding(allFindings[i]!));

    const propertiesHold = propResults.length > 0 && propResults.every((r) => r.held);
    const normalUseWorks = normals.length > 0 ? normalResults.every((r) => r.held) : propertiesHold;
    lastPropertiesHold = propertiesHold;
    lastNormalUseWorks = normalUseWorks;

    if (propertiesHold && normalUseWorks) {
      return ProofResultSchema.parse({
        passed: true,
        attempts: attempt,
        propertiesHold: true,
        normalUseWorks: true,
        rules,
        testResults: results,
      });
    }

    feedback = formatFeedback(allFindings, results, propertiesHold, normalUseWorks);
    if (attempt < MAX_ATTEMPTS && needsTestRewrite(results)) {
      findings = FindingSchema.array().parse(await writeProperties(source, feedback));
    }
  }

  return ProofResultSchema.parse({
    passed: false,
    attempts: MAX_ATTEMPTS,
    propertiesHold: lastPropertiesHold,
    normalUseWorks: lastNormalUseWorks,
    rules: lastRules,
    testResults: lastResults,
    ...(feedback !== undefined ? { detail: feedback } : {}),
  });
}
