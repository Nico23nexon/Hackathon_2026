import { FindingSchema, MAX_SOURCE_CHARS, RuleSchema, type Finding, type Rule } from "@firewall/shared";
import { toFunctionSelector } from "viem";
import { callGrokStructured } from "./grok.js";
import { FINDINGS_OUTPUT_SCHEMA, RULES_OUTPUT_SCHEMA } from "./output-schemas.js";
import {
  PROPERTY_WRITER_SYSTEM,
  RULE_PICKER_SYSTEM,
  propertyWriterUser,
  rulePickerUser,
} from "./prompts.js";
import {
  FINDING_ID_PATTERN,
  HARNESS_IMPORT,
  TARGET_IMPORT,
  isNormalFindingId,
  testContractName,
} from "./sandbox-layout.js";

const MAX_ATTEMPTS = 2;

/** Foundry cheatcode address (Vm / hevm). */
const VM_ADDRESS = "0x7109709ecfa91a80626ff3989d68f67f5b1dd12d";

/** The model answered, but the answer failed validation. Its message is fed back on retry. */
export class AgentOutputError extends Error {
  override name = "AgentOutputError";
}

const FindingWithTestSchema = FindingSchema.required({ testSource: true });

const FORBIDDEN_IN_TEST: Array<[RegExp, string]> = [
  [/\bvm\s*\.\s*(ffi|tryFfi)\b/, "vm.ffi is not allowed"],
  [/\bvm\s*\.\s*(env\w*|setEnv)\b/, "environment cheatcodes are not allowed"],
  [/\bvm\s*\.\s*(\w*File\w*|readDir|readLine|writeLine|fsMetadata|projectRoot|exists|isDir|isFile)\b/, "file cheatcodes are not allowed"],
  [/\bvm\s*\.\s*(\w*Fork\w*|rpc\w*|makePersistent)\b/, "fork and RPC cheatcodes are not allowed"],
  [/\bvm\s*\.\s*(\w*[bB]roadcast\w*)\b/, "broadcast cheatcodes are not allowed"],
  [/\bvm\s*\.\s*etch\b/, "vm.etch is not allowed"],
  [/\bvm\s*\.\s*(sleep|unixTime|prompt)\b/, "vm.sleep/unixTime/prompt are not allowed"],
  [/\b(Vm|VmSafe)\s*(constant|immutable|private|internal|public| )\s*\w+\s*=/, "Vm/VmSafe type aliasing is not allowed"],
  [/hevm\s+cheat\s+code/i, "hevm cheat code is not allowed"],
  [new RegExp(VM_ADDRESS, "i"), "Foundry cheatcode address is not allowed"],
  [/\bassembly\b/, "inline assembly is not allowed"],
  [/\bselfdestruct\b/, "selfdestruct is not allowed"],
];

/** Strip line and block comments without touching string or hex string literals. */
export function stripComments(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    const next = source[i + 1];

    if (c === '"' || c === "'") {
      const quote = c;
      out += c;
      i += 1;
      while (i < source.length) {
        const ch = source[i]!;
        out += ch;
        i += 1;
        if (ch === "\\") {
          if (i < source.length) {
            out += source[i]!;
            i += 1;
          }
          continue;
        }
        if (ch === quote) break;
      }
      continue;
    }

    if (c === "/" && next === "/") {
      out += "  ";
      i += 2;
      while (i < source.length && source[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }

    if (c === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < source.length) {
        if (source[i] === "*" && source[i + 1] === "/") {
          out += "  ";
          i += 2;
          break;
        }
        out += source[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      continue;
    }

    out += c;
    i += 1;
  }
  return out;
}

/** True when the contract source sends native AVAX (.call{value, .transfer, or .send). */
export function sourceSendsAvax(source: string): boolean {
  const code = stripComments(source);
  return /\.call\s*\{[^}]*\bvalue\s*:/.test(code) || /\.transfer\s*\(/.test(code) || /\.send\s*\(/.test(code);
}

function callsDeployReentrantCaller(testSource: string): boolean {
  return /\bdeployReentrantCaller\s*\(/.test(stripComments(testSource));
}

/** Reentrancy safety tests must seed another user's 10 ether and assert both bounds. */
export function reentrancyTestProblems(testSource: string): string[] {
  const code = stripComments(testSource);
  const problems: string[] = [];
  if (!/\bmakeAddr\s*\(/.test(code)) {
    problems.push("reentrancy test must fund another user via makeAddr in setUp");
  }
  if (!/\b10\s+ether\b/.test(code)) {
    problems.push("reentrancy test must seed the target with another user's 10 ether deposit in setUp");
  }
  if (!/\bassertLe\s*\(/.test(code)) {
    problems.push("reentrancy test must assertLe that the caller holds no more than it deposited");
  }
  if (!/\bassertGe\s*\(/.test(code)) {
    problems.push("reentrancy test must assertGe that the bank still holds at least the honest 10 ether");
  }
  if (/\b(vm\s*\.\s*)?expectRevert\b/.test(code)) {
    problems.push("reentrancy test must not expectRevert: execute must succeed under NO_REENTRANCY; assert balances after");
  }
  return problems;
}

/**
 * Cross-finding checks after each property-writer answer.
 * Rejects answers that omit a ReentrantCaller safety test when the source sends AVAX,
 * so the retry loop can fix that before Foundry runs.
 */
export function findingSetProblems(findings: Finding[], source: string): string[] {
  const problems: string[] = [];
  const normals = findings.filter((f) => isNormalFindingId(f.id));
  const properties = findings.filter((f) => !isNormalFindingId(f.id));

  if (normals.length !== 1) {
    problems.push(`exactly one finding id must start with "normal-" (found ${normals.length})`);
  }
  if (properties.length < 1 || properties.length > 2) {
    problems.push(`need 1 or 2 safety findings besides normal-* (found ${properties.length})`);
  }
  if (sourceSendsAvax(source)) {
    const reentrantFindings = properties.filter(
      (f) => typeof f.testSource === "string" && callsDeployReentrantCaller(f.testSource),
    );
    if (reentrantFindings.length === 0) {
      problems.push(
        "contract sends AVAX (.call{value / .transfer / .send): at least one safety finding must call deployReentrantCaller(...). Seed the target with another user's deposit in setUp so re-entry has funds to take; on a safe contract the test simply holds.",
      );
    }
    for (const finding of reentrantFindings) {
      for (const p of reentrancyTestProblems(finding.testSource!)) {
        problems.push(`${finding.id}: ${p}`);
      }
    }
  }
  if (sourceHasInitialize(source)) {
    for (const f of findings) {
      if (typeof f.testSource !== "string") continue;
      const code = stripComments(f.testSource);
      if (/deployTarget\s*\([\s\S]*?,\s*""\s*\)/.test(code) || !/\binitialize\b/.test(code)) {
        problems.push(
          `${f.id}: contract declares initialize(); deployTarget initData must be abi.encodeCall(...initialize, (...)), never ""`,
        );
      }
    }
  }
  return problems;
}

/** Names of non-abstract contracts declared in a Solidity source. */
export function declaredContracts(source: string): string[] {
  const code = stripComments(source);
  const names = new Set<string>();
  for (const match of code.matchAll(/(\babstract\s+)?\bcontract\s+([A-Za-z_][A-Za-z0-9_]*)/g)) {
    if (match[1] === undefined && match[2] !== undefined) names.add(match[2]);
  }
  return [...names];
}

function assertSource(source: string): void {
  if (source.trim() === "") throw new Error("contract source is empty");
  if (source.length > MAX_SOURCE_CHARS) {
    throw new Error(`contract source is longer than ${MAX_SOURCE_CHARS} characters`);
  }
}

function formatIssues(issues: Array<{ path: Array<string | number>; message: string }>): string {
  return issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
}

function withValidationFeedback(feedback: string | undefined, error: AgentOutputError): string {
  const note = `Your previous answer was rejected by validation:\n${error.message}`;
  return feedback === undefined || feedback.trim() === "" ? note : `${feedback}\n\n${note}`;
}

async function withRetries<T>(
  feedback: string | undefined,
  attempt: (feedback: string | undefined) => Promise<T>,
): Promise<T> {
  let current = feedback;
  let lastError: AgentOutputError | undefined;
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    try {
      return await attempt(current);
    } catch (error) {
      if (!(error instanceof AgentOutputError)) throw error;
      lastError = error;
      current = withValidationFeedback(feedback, error);
    }
  }
  throw lastError ?? new AgentOutputError("no attempt was made");
}

function listField(raw: unknown, field: string): unknown[] {
  if (typeof raw !== "object" || raw === null || !Array.isArray((raw as Record<string, unknown>)[field])) {
    throw new AgentOutputError(`answer must be an object with a "${field}" array`);
  }
  return (raw as Record<string, unknown[]>)[field]!;
}

function sourceHasInitialize(source: string): boolean {
  return /\bfunction\s+initialize\s*\(/.test(stripComments(source));
}

/** Static checks that testSource follows the interface agreed with the defender runner. */
export function testSourceProblems(
  finding: Finding & { testSource: string },
  contractNames: string[],
  source?: string,
): string[] {
  const problems: string[] = [];
  const code = stripComments(finding.testSource);
  const expected = testContractName(finding.id);

  if (!/\bpragma\s+solidity\s+[^;]*0\.8\.28\s*;/.test(code)) {
    problems.push(`must declare "pragma solidity 0.8.28;"`);
  }

  const importPaths = [...code.matchAll(/\bimport\b[^;]*?["']([^"']+)["']\s*;/g)].map((m) => m[1]);
  for (const path of importPaths) {
    if (path !== HARNESS_IMPORT && path !== TARGET_IMPORT) problems.push(`import "${path}" is not allowed`);
  }
  if (!importPaths.includes(HARNESS_IMPORT)) {
    problems.push(`must import {Harness} or {Harness, ReentrantCaller} from "${HARNESS_IMPORT}"`);
  }

  const harnessImport = new RegExp(
    `\\bimport\\s*\\{([^}]*)\\}\\s*from\\s*["']${HARNESS_IMPORT.replace(/[./]/g, "\\$&")}["']`,
  );
  const harnessNames =
    harnessImport.exec(code)?.[1]?.split(",").map((s) => s.trim().split(/\s+/).pop() ?? "") ?? [];
  if (!harnessNames.includes("Harness")) problems.push(`must import Harness from "${HARNESS_IMPORT}"`);
  for (const name of harnessNames) {
    if (name !== "Harness" && name !== "ReentrantCaller") {
      problems.push(`import "${name}" from "${HARNESS_IMPORT}" is not allowed`);
    }
  }
  if (harnessNames.includes("ReentrantCaller") && isNormalFindingId(finding.id)) {
    problems.push("normal-* findings must not use ReentrantCaller");
  }
  if (harnessNames.includes("ReentrantCaller") && !/\bdeployReentrantCaller\s*\(/.test(code)) {
    problems.push("must call deployReentrantCaller(...) when importing ReentrantCaller");
  }

  const targetImport = new RegExp(`\\bimport\\s*\\{([^}]*)\\}\\s*from\\s*["']${TARGET_IMPORT.replace(/[./]/g, "\\$&")}["']`);
  const imported = targetImport.exec(code)?.[1]?.split(",").map((s) => s.trim().split(/\s+/)[0] ?? "") ?? [];
  if (imported.length === 0) {
    problems.push(`must import the target contract by name from "${TARGET_IMPORT}"`);
  }
  for (const name of imported) {
    if (!contractNames.includes(name)) problems.push(`imported "${name}" is not a contract in the source`);
  }

  const declarations = [...code.matchAll(/\b(contract|interface|library)\s+([A-Za-z_][A-Za-z0-9_]*)/g)];
  if (declarations.length !== 1) {
    problems.push(`must declare exactly one contract (found ${declarations.length} contract/interface/library declarations)`);
  }
  if (!new RegExp(`\\bcontract\\s+${expected}\\s+is\\s+Harness\\b`).test(code)) {
    problems.push(`must declare "contract ${expected} is Harness"`);
  }
  if (!/\bdeployTarget\s*\(/.test(code)) problems.push("must deploy the target with deployTarget(...)");
  if (!/\bfunction\s+test\w*\s*\(/.test(code)) problems.push("must contain at least one test function");
  if (source !== undefined && sourceHasInitialize(source)) {
    // Proxy storage is empty; skipping initialize leaves NotInitialized on every call.
    if (!/\binitialize\b/.test(code)) {
      problems.push(
        'source declares initialize(): deployTarget initData must be abi.encodeCall(...initialize, (...)), not ""',
      );
    }
  }

  for (const [pattern, message] of FORBIDDEN_IN_TEST) {
    if (pattern.test(code)) problems.push(message);
  }
  return problems;
}

/**
 * Property writer. Asks Grok for safety properties plus a Foundry test per property.
 * `feedback` carries compiler errors (or other runner output) from a previous attempt.
 */
export async function writeProperties(source: string, feedback?: string): Promise<Finding[]> {
  assertSource(source);
  const contractNames = declaredContracts(source);

  return withRetries(feedback, async (currentFeedback) => {
    const raw = await callGrokStructured({
      name: "firewall_findings",
      schema: FINDINGS_OUTPUT_SCHEMA,
      system: PROPERTY_WRITER_SYSTEM,
      user: propertyWriterUser(source, contractNames, currentFeedback),
    });

    const problems: string[] = [];
    const findings: Finding[] = [];
    const seen = new Set<string>();
    listField(raw, "findings").forEach((item, index) => {
      const parsed = FindingWithTestSchema.safeParse(item);
      if (!parsed.success) {
        problems.push(`findings[${index}]: ${formatIssues(parsed.error.issues)}`);
        return;
      }
      const finding = parsed.data;
      if (!FINDING_ID_PATTERN.test(finding.id)) problems.push(`findings[${index}].id "${finding.id}" is not kebab-case`);
      if (seen.has(finding.id)) problems.push(`findings[${index}].id "${finding.id}" is duplicated`);
      seen.add(finding.id);
      for (const p of testSourceProblems(finding, contractNames, source)) {
        problems.push(`findings[${index}] (${finding.id}).testSource: ${p}`);
      }
      findings.push(finding);
    });

    if (findings.length === 0) problems.push("no findings returned");
    problems.push(...findingSetProblems(findings, source));
    if (problems.length > 0) throw new AgentOutputError(problems.join("\n"));
    return findings;
  });
}

function functionDeclared(source: string, name: string): boolean {
  return new RegExp(`\\bfunction\\s+${name}\\s*\\(`).test(stripComments(source));
}

function toRule(item: unknown, source: string): Rule {
  if (typeof item === "object" && item !== null && (item as { type?: unknown }).type === "RESTRICTED_FUNCTION") {
    const { signature, allowed } = item as { signature?: unknown; allowed?: unknown };
    if (typeof signature !== "string") throw new AgentOutputError("RESTRICTED_FUNCTION needs a signature");
    const name = /^([A-Za-z_][A-Za-z0-9_]*)\(/.exec(signature)?.[1];
    if (name === undefined || !functionDeclared(source, name)) {
      throw new AgentOutputError(`RESTRICTED_FUNCTION signature "${signature}" is not a function in the source`);
    }
    let selector: string;
    try {
      selector = toFunctionSelector(signature);
    } catch {
      throw new AgentOutputError(`RESTRICTED_FUNCTION signature "${signature}" is not a valid signature`);
    }
    const lowerCode = stripComments(source).toLowerCase();
    if (Array.isArray(allowed)) {
      for (const addr of allowed) {
        if (typeof addr === "string" && !lowerCode.includes(addr.toLowerCase())) {
          throw new AgentOutputError(`RESTRICTED_FUNCTION address ${addr} does not appear in the source`);
        }
      }
    }
    item = { type: "RESTRICTED_FUNCTION", selector, allowed };
  }
  const parsed = RuleSchema.safeParse(item);
  if (!parsed.success) throw new AgentOutputError(formatIssues(parsed.error.issues));
  return parsed.data;
}

/**
 * Rule picker. Asks Grok which firewall rules to enable for the contract.
 * `feedback` carries proof-loop output (failing properties, broken normal use) from a previous attempt.
 */
export async function pickRules(source: string, findings: Finding[], feedback?: string): Promise<Rule[]> {
  assertSource(source);
  const validFindings = findings.map((f) => FindingSchema.parse(f));
  const contractNames = declaredContracts(source);

  return withRetries(feedback, async (currentFeedback) => {
    const raw = await callGrokStructured({
      name: "firewall_rules",
      schema: RULES_OUTPUT_SCHEMA,
      system: RULE_PICKER_SYSTEM,
      user: rulePickerUser(source, contractNames, validFindings, currentFeedback),
    });

    const problems: string[] = [];
    const rules: Rule[] = [];
    const keys = new Set<string>();
    listField(raw, "rules").forEach((item, index) => {
      try {
        const rule = toRule(item, source);
        const key = rule.type === "RESTRICTED_FUNCTION" ? `${rule.type}:${rule.selector}` : rule.type;
        if (keys.has(key)) throw new AgentOutputError(`duplicate rule ${key}`);
        keys.add(key);
        rules.push(rule);
      } catch (error) {
        if (!(error instanceof AgentOutputError)) throw error;
        problems.push(`rules[${index}]: ${error.message}`);
      }
    });

    if (problems.length > 0) throw new AgentOutputError(problems.join("\n"));
    return rules;
  });
}
