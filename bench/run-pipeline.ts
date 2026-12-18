import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ProofResult, Rule } from "@firewall/shared";
import type { ProofEvent } from "../defender/src/prove.js";
import { loadTesterSource } from "./tester-input.js";

// Bench pipeline runner. Does not start unless argv contains --go.
// Saves after every case, resumes unfinished cases, and stops at 17:05 Europe/Vienna.
// Unfinished cases stay "not finished" and are never counted as success.

const here = dirname(fileURLToPath(import.meta.url));
const casesDir = join(here, "cases");
const resultsDir = join(here, "results");
const statePath = join(resultsDir, "run-state.json");
const ROOT_ENV = join(here, "..", ".env");
const STOP_DATE = "2026-12-18";
const STOP_MINUTES = 17 * 60 + 5;

interface CaseMeta {
  id: string;
  name: string;
  category: string;
  hasBug: boolean;
  description: string;
}

interface CaseResult {
  folder: string;
  id: string;
  hasBug: boolean;
  status: "finished" | "not finished" | "error";
  found: boolean | null;
  protected: boolean | null;
  seconds: number | null;
  apiCalls: number | null;
  rules: Rule[] | null;
  detail: string | null;
  errors: string[];
}

interface RunState {
  startedAt: string;
  updatedAt: string;
  stopAt: string;
  results: CaseResult[];
}

function viennaClock(now = new Date()): { ymd: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Vienna",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  const hour = Number(value("hour"));
  const minute = Number(value("minute"));
  return { ymd: `${value("year")}-${value("month")}-${value("day")}`, minutes: hour * 60 + minute };
}

function pastStop(now = new Date()): boolean {
  const clock = viennaClock(now);
  if (clock.ymd > STOP_DATE) return true;
  if (clock.ymd < STOP_DATE) return false;
  return clock.minutes >= STOP_MINUTES;
}

function stopStamp(): string {
  return "2026-12-18T17:05:00+01:00";
}

function loadMeta(folder: string): CaseMeta {
  return JSON.parse(readFileSync(join(casesDir, folder, "case.json"), "utf8")) as CaseMeta;
}

function classify(proof: ProofResult): Pick<CaseResult, "found" | "protected" | "detail" | "rules"> {
  const protectedOk = proof.passed;
  const noViolation = proof.detail === "No violation found";
  const found = protectedOk || (!noViolation && (proof.attempts > 0 || proof.propertiesHold === false));
  return {
    found,
    protected: protectedOk,
    detail: proof.detail ?? null,
    rules: proof.rules,
  };
}

function save(state: RunState): void {
  mkdirSync(resultsDir, { recursive: true });
  state.updatedAt = new Date().toISOString();
  const tmpPath = `${statePath}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(state, null, 2) + "\n");
  renameSync(tmpPath, statePath);
}

function loadState(): RunState {
  if (!existsSync(statePath)) {
    return {
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      stopAt: stopStamp(),
      results: [],
    };
  }
  return JSON.parse(readFileSync(statePath, "utf8")) as RunState;
}

function unfinishedRow(folder: string, meta: CaseMeta, detail: string): CaseResult {
  return {
    folder,
    id: meta.id,
    hasBug: meta.hasBug,
    status: "not finished",
    found: null,
    protected: null,
    seconds: null,
    apiCalls: null,
    rules: null,
    detail,
    errors: [],
  };
}

if (!process.argv.includes("--go")) {
  console.error("pipeline paused: pass --go only after the user says go. No API call made.");
  process.exit(0);
}

if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);
if (!process.env.XAI_API_KEY || !process.env.XAI_MODEL) {
  console.error("XAI_API_KEY and XAI_MODEL must be set. No results produced.");
  process.exit(1);
}

const { prove } = await import("../defender/src/prove.js");
const { pickRules, writeProperties } = await import("../tester/src/agents.js");

const folders = readdirSync(casesDir)
  .filter((name) => /^\d{3}-/.test(name))
  .sort();

const state = loadState();
const done = new Set(state.results.filter((row) => row.status === "finished").map((row) => row.folder));

for (const folder of folders) {
  if (done.has(folder)) continue;

  const meta = loadMeta(folder);
  if (pastStop()) {
    state.results = state.results.filter((row) => row.folder !== folder);
    state.results.push(unfinishedRow(folder, meta, "hard stop 17:05 Europe/Vienna"));
    save(state);
    continue;
  }

  const source = loadTesterSource(join(casesDir, folder));
  const t0 = Date.now();
  let apiCalls = 0;
  const writeCounted: typeof writeProperties = async (src, feedback) => {
    apiCalls += 1;
    return writeProperties(src, feedback);
  };
  const pickCounted: typeof pickRules = async (src, findings, feedback) => {
    apiCalls += 1;
    return pickRules(src, findings, feedback);
  };

  const result: CaseResult = {
    folder,
    id: meta.id,
    hasBug: meta.hasBug,
    status: "error",
    found: null,
    protected: null,
    seconds: null,
    apiCalls: null,
    rules: null,
    detail: null,
    errors: [],
  };

  try {
    const onEvent = (event: ProofEvent) => {
      console.log(`  [${folder} +${Date.now() - t0}ms] ${event.message}`);
    };
    const proof = await prove(source, writeCounted, pickCounted, { onEvent });
    const classified = classify(proof);
    result.status = "finished";
    result.found = classified.found;
    result.protected = classified.protected;
    result.detail = classified.detail;
    result.rules = classified.rules;
  } catch (error) {
    result.errors.push(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
  }

  result.seconds = Math.round((Date.now() - t0) / 1000);
  result.apiCalls = apiCalls;
  state.results = state.results.filter((row) => row.folder !== folder);
  state.results.push(result);
  save(state);
  console.log(
    `${folder}: ${result.status} found=${result.found} protected=${result.protected} ${result.seconds}s calls=${result.apiCalls}`,
  );
}

for (const folder of folders) {
  const row = state.results.find((item) => item.folder === folder);
  if (row?.status === "finished" || row?.status === "error" || row?.status === "not finished") continue;
  const meta = loadMeta(folder);
  state.results.push(unfinishedRow(folder, meta, "case was not finished"));
  save(state);
}

const unfinished = state.results.filter((row) => row.status !== "finished");
console.log(`saved ${state.results.length} case rows; not finished or error: ${unfinished.length}`);
