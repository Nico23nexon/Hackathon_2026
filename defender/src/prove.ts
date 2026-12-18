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
  /** Cancels pending LLM waits and forge child processes. */
  signal?: AbortSignal;
}

const MAX_ATTEMPTS = 4;
const TEST_FIX_PREFIXES = [
  "COMPILE_ERROR",
  "NO_TEST_SOURCE",
  "FORBIDDEN_CHEATCODE",
  "INVALID_FINDING_ID",
  "NO_TESTS_RUN",
];
const INFRA_ERROR_PREFIXES = ["TIMEOUT", "RUNNER_ERROR", "UNSUPPORTED_RULE"];
const NON_PROPERTY_ERROR_PREFIXES = [...TEST_FIX_PREFIXES, ...INFRA_ERROR_PREFIXES];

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
  const normals = findings.filter((f) => isNormalFinding(f));
  if (normals.length === 0) {
    return "At least one normal-use finding (id starting with 'normal-') is required.";
  }
  const missingSource = findings.filter((f) => !f.testSource || f.testSource.trim() === "");
  if (missingSource.length > 0) {
    return `Missing testSource for finding(s): ${missingSource.map((f) => f.id).join(", ")}`;
  }
  return undefined;
}

function hasPrefix(detail: string | undefined, prefixes: readonly string[]): boolean {
  return detail !== undefined && prefixes.some((p) => detail.startsWith(p));
}

function needsTestRewrite(results: TestResult[]): boolean {
  return results.some((r) => !r.held && hasPrefix(r.detail, TEST_FIX_PREFIXES));
}

function isRealPropertyFailure(result: TestResult): boolean {
  return !result.held && !hasPrefix(result.detail, NON_PROPERTY_ERROR_PREFIXES);
}

function formatFeedback(
  findings: Finding[],
  results: TestResult[],
  propertiesHold: boolean,
  normalUseWorks: boolean,
): string {
  const lines: string[] = [];
  if (!propertiesHold) lines.push("One or more safety properties failed.");
  if (!normalUseWorks) lines.push("One or more normal-use checks failed.");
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
 * Emits `step` events before each slow LLM or Foundry call so live UIs stay responsive.
 */

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error("proof aborted");
    err.name = "AbortError";
    throw err;
  }
}

export async function prove(
  source: string,
  writeProperties: WriteProperties,
  pickRules: PickRules,
  options?: ProveOptions,
): Promise<ProofResult> {
  const emit = options?.onEvent ?? (() => {});
  const signal = options?.signal;
  const extraNormals =
    options?.normalFindings !== undefined ? FindingSchema.array().parse(options.normalFindings) : [];

  assertNotAborted(signal);
  emit({ agent: "tester", status: "running", step: "read_contract", message: "Reading contract source" });
  emit({ agent: "tester", status: "running", step: "write_test", message: "Writing safety property tests" });
  let findings = FindingSchema.array().parse(await writeProperties(source));
  emit({
    agent: "tester",
    status: "passed",
    step: "write_test",
    message: `${findings.length} finding(s) received`,
  });

  let baselineRan = false;
  let protectedAttempts = 0;
  let lastRules: Rule[] = [];
  let lastResults: TestResult[] = [];
  let lastPropertiesHold = false;
  let lastNormalUseWorks = false;
  let feedback: string | undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    assertNotAborted(signal);
    const allFindings = mergeFindings(findings, extraNormals);
    const problem = findTestProblems(allFindings);
    if (problem !== undefined) {
      feedback = problem;
      baselineRan = false;
      lastPropertiesHold = false;
      lastNormalUseWorks = false;
      emit({ agent: "defender", status: "failed", step: "write_test", message: `attempt ${attempt}: ${problem}` });
      if (attempt < MAX_ATTEMPTS) {
        emit({
          agent: "tester",
          status: "running",
          step: "write_test",
          message: `attempt ${attempt}: rewriting tests from feedback`,
        });
        findings = FindingSchema.array().parse(await writeProperties(source, feedback));
      }
      continue;
    }

    if (!baselineRan) {
      emit({
        agent: "defender",
        target: "unprotected",
        status: "running",
        step: "find_bug",
        message: "Running tests without firewall to find vulnerabilities",
      });
      const baseResults = await Promise.all(
        allFindings.map((f) =>
          runTest({
            source,
            testSource: f.testSource!,
            findingId: f.id,
            property: f.property,
            ...(signal !== undefined ? { signal } : {}),
          }),
        ),
      );
      lastResults = baseResults;

      for (let i = 0; i < allFindings.length; i++) {
        const f = allFindings[i]!;
        const r = baseResults[i]!;
        const isRealBug = !isNormalFinding(f) && isRealPropertyFailure(r);
        emit({
          agent: "defender",
          target: "unprotected",
          status: r.held ? "passed" : "failed",
          step: "find_bug",
          message: isRealBug
            ? `Bug found: ${f.property} (${f.id})`
            : `plain: ${f.id} ${r.held ? "held" : "failed"} (${r.runs} runs)`,
        });
      }

      const basePropResults = baseResults.filter((_, i) => !isNormalFinding(allFindings[i]!));
      const baseNormalResults = baseResults.filter((_, i) => isNormalFinding(allFindings[i]!));
      const baseNormalWorks = baseNormalResults.every((r) => r.held);

      if (needsTestRewrite(baseResults)) {
        feedback = formatFeedback(allFindings, baseResults, false, baseNormalWorks);
        baselineRan = false;
        lastPropertiesHold = false;
        lastNormalUseWorks = false;
        if (attempt < MAX_ATTEMPTS) {
          emit({
            agent: "tester",
            status: "running",
            step: "write_test",
            message: `attempt ${attempt}: rewriting tests after compile/sandbox error`,
          });
          assertNotAborted(signal);
          findings = FindingSchema.array().parse(await writeProperties(source, feedback));
        }
        continue;
      }

      const hasRealFailure = basePropResults.some(isRealPropertyFailure);
      if (!hasRealFailure) {
        const hasInfraError = basePropResults.some((r) => !r.held && hasPrefix(r.detail, INFRA_ERROR_PREFIXES));
        if (hasInfraError) {
          return ProofResultSchema.parse({
            passed: false,
            attempts: protectedAttempts,
            propertiesHold: false,
            normalUseWorks: baseNormalWorks,
            rules: lastRules,
            testResults: baseResults,
            detail: formatFeedback(allFindings, baseResults, false, baseNormalWorks),
          });
        }

        emit({
          agent: "defender",
          target: "unprotected",
          status: "passed",
          step: "find_bug",
          message: "No violation found",
        });
        return ProofResultSchema.parse({
          passed: false,
          attempts: protectedAttempts,
          propertiesHold: true,
          normalUseWorks: baseNormalWorks,
          rules: lastRules,
          testResults: baseResults,
          detail: "No violation found",
        });
      }

      baselineRan = true;
    }

    protectedAttempts += 1;
    assertNotAborted(signal);
    emit({
      agent: "tester",
      status: "running",
      step: "pick_rule",
      message: `attempt ${attempt}: selecting firewall rules`,
    });
    const rules = RuleSchema.array().parse(await pickRules(source, allFindings, feedback));
    lastRules = rules;

    if (rules.length === 0) {
      emit({
        agent: "tester",
        status: "running",
        step: "pick_rule",
        message: `attempt ${attempt}: 0 rules picked`,
      });
    } else {
      for (const rule of rules) {
        emit({
          agent: "tester",
          status: "running",
          step: "pick_rule",
          ruleType: rule.type,
          message: `attempt ${attempt}: picked ${rule.type}`,
        });
      }
    }

    emit({
      agent: "defender",
      target: "protected",
      status: "running",
      step: "prove",
      ...(rules[0] !== undefined ? { ruleType: rules[0].type } : {}),
      message: `attempt ${attempt}: proving safety and normal use behind FirewallProxy`,
    });
    const results = await Promise.all(
      allFindings.map((f) =>
        runTest({
          source,
          testSource: f.testSource!,
          findingId: f.id,
          property: f.property,
          rules,
          ...(signal !== undefined ? { signal } : {}),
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
        step: "prove",
        ...(rules[0] !== undefined ? { ruleType: rules[0].type } : {}),
        status: r.held ? "passed" : "failed",
        message: `attempt ${attempt}: ${f.id} ${r.held ? "held" : "failed"} (${r.runs} runs)`,
      });
    }

    const propResults = results.filter((_, i) => !isNormalFinding(allFindings[i]!));
    const normalResults = results.filter((_, i) => isNormalFinding(allFindings[i]!));

    const propertiesHold = propResults.length > 0 && propResults.every((r) => r.held);
    const normalUseWorks = normalResults.length > 0 && normalResults.every((r) => r.held);
    lastPropertiesHold = propertiesHold;
    lastNormalUseWorks = normalUseWorks;

    if (propertiesHold && normalUseWorks) {
      return ProofResultSchema.parse({
        passed: true,
        attempts: protectedAttempts,
        propertiesHold: true,
        normalUseWorks: true,
        rules,
        testResults: results,
      });
    }

    feedback = formatFeedback(allFindings, results, propertiesHold, normalUseWorks);
    if (attempt < MAX_ATTEMPTS && needsTestRewrite(results)) {
      emit({
        agent: "tester",
        status: "running",
        step: "write_test",
        message: `attempt ${attempt}: rewriting tests after protected compile/sandbox error`,
      });
      assertNotAborted(signal);
      findings = FindingSchema.array().parse(await writeProperties(source, feedback));
      baselineRan = false;
    }
  }

  return ProofResultSchema.parse({
    passed: false,
    attempts: protectedAttempts,
    propertiesHold: lastPropertiesHold,
    normalUseWorks: lastNormalUseWorks,
    rules: lastRules,
    testResults: lastResults,
    ...(feedback !== undefined ? { detail: feedback } : {}),
  });
}
