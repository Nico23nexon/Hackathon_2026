import type { DemoRunEvent } from "./run-event.js";

export type ContractCheckResult =
  | { kind: "protected"; rule: string }
  | { kind: "no-rule" }
  | { kind: "clean" }
  | { kind: "error"; message: string };

const PROTECTED_PREFIX = "Bug found, protected by ";
const ANALYSIS_ERROR =
  /COMPILE_ERROR|NO_TEST_SOURCE|FORBIDDEN_CHEATCODE|INVALID_FINDING_ID|NO_TESTS_RUN|TIMEOUT|RUNNER_ERROR|UNSUPPORTED_RULE|compile\/sandbox error|run error:|proof timed out/i;

/** One on-screen sentence for a finished local contract check. Never DRAINED or BLOCKED. */
export function contractResultLabel(result: ContractCheckResult): string {
  if (result.kind === "protected") return `${PROTECTED_PREFIX}${result.rule}`;
  if (result.kind === "no-rule") return "Bug found, no rule fits: fix the code";
  if (result.kind === "clean") return "No violation found";
  return sanitizeResult(result.message);
}

export function contractResultFromRun(
  events: readonly DemoRunEvent[],
  error: string | null,
  running: boolean,
): ContractCheckResult | null {
  if (running) return null;
  if (error !== null && error.trim() !== "") {
    return { kind: "error", message: error };
  }
  if (events.length === 0) return null;

  if (events.some((event) => event.message === "No violation found")) {
    return { kind: "clean" };
  }

  const last = events[events.length - 1]!;
  if (last.message.startsWith("proof passed")) {
    const rule = lastPickedRule(events);
    if (rule !== null) return { kind: "protected", rule };
    return { kind: "no-rule" };
  }

  const analysisFailed = events.some((event) => ANALYSIS_ERROR.test(event.message));
  const foundBug = events.some((event) => event.message.startsWith("Bug found:"));
  const pickedRules = events.some(
    (event) => event.step === "pick_rule" || /attempt \d+: (picked |0 rules picked)/.test(event.message),
  );

  if (last.message.startsWith("proof failed") || last.message.includes("0 rules picked")) {
    if (foundBug || pickedRules) return { kind: "no-rule" };
    if (analysisFailed) {
      return { kind: "error", message: "Could not finish analysis of this contract." };
    }
    return { kind: "error", message: firstLine(last.message) };
  }

  if (
    last.status === "failed" ||
    last.message.startsWith("run error:") ||
    last.message.startsWith("proof timed out") ||
    analysisFailed
  ) {
    return { kind: "error", message: firstLine(last.message) };
  }

  return { kind: "error", message: firstLine(last.message) };
}

function lastPickedRule(events: readonly DemoRunEvent[]): string | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i]!;
    if (event.ruleType) return event.ruleType;
    const match = /^attempt \d+: picked ([A-Z0-9_]+)$/.exec(event.message);
    if (match?.[1]) return match[1];
  }
  return null;
}

function firstLine(message: string): string {
  const line = message.split("\n")[0]?.trim() ?? "";
  return line === "" ? "The check failed." : line;
}

function sanitizeResult(message: string): string {
  return message.replace(/\b(DRAINED|BLOCKED)\b/gi, "").replace(/\s{2,}/g, " ").trim() || "The check failed.";
}
