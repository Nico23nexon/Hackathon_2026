import { spawn } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Finding } from "@firewall/shared";
import { FINDING_ID_PATTERN, HARNESS_PATH, TARGET_PATH, testContractName, testPath } from "../src/sandbox-layout.js";

// Local Foundry sandbox for the tester evaluation only (owner D runs the product sandbox).
// Same limits as AGENTS.md: ffi off, no fs_permissions, no RPC, offline solc, no secrets in env, 60 s timeout.

const here = dirname(fileURLToPath(import.meta.url));
const FORGE_STD = join(here, "..", "..", "lib", "forge-std");
const HARNESS_SOURCE = join(here, "sandbox", "Harness.sol");
const TIMEOUT_MS = 60_000;
const FUZZ_SEED = "0x46495245";
/** Host svm caches, relative to HOME. Linux: ~/.local/share/svm. macOS: ~/Library/Application Support/svm or ~/.svm. */
const SVM_HOME_RELATIVE_PATHS = [
  [".local", "share", "svm"],
  ["Library", "Application Support", "svm"],
  [".svm"],
] as const;

function linkExistingSvmCache(tmpHome: string): void {
  const hostHome = homedir();
  for (const parts of SVM_HOME_RELATIVE_PATHS) {
    const hostPath = join(hostHome, ...parts);
    if (!existsSync(hostPath)) continue;
    const destPath = join(tmpHome, ...parts);
    mkdirSync(dirname(destPath), { recursive: true });
    try {
      symlinkSync(hostPath, destPath, "junction");
    } catch {
      // Offline compile fails clearly if svm is missing.
    }
  }
}

const FOUNDRY_TOML = `[profile.default]
src = "src"
test = "test"
out = "out"
libs = ["lib"]
solc_version = "0.8.28"
auto_detect_solc = false
offline = true
ffi = false
fs_permissions = []
`;

export interface ForgeRun {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface TestOutcome {
  findingId: string;
  test: string;
  passed: boolean;
  reason?: string;
  counterexample?: string;
}

export function prepareSandbox(source: string, findings: Finding[]): string {
  const dir = mkdtempSync(join(tmpdir(), "firewall-eval-"));
  mkdirSync(join(dir, "src"));
  mkdirSync(join(dir, "test"));
  mkdirSync(join(dir, "lib"));
  linkExistingSvmCache(dir);
  try {
    symlinkSync(FORGE_STD, join(dir, "lib", "forge-std"), "junction");
  } catch {
    cpSync(FORGE_STD, join(dir, "lib", "forge-std"), { recursive: true });
  }
  writeFileSync(join(dir, "foundry.toml"), FOUNDRY_TOML);
  writeFileSync(join(dir, "remappings.txt"), "forge-std/=lib/forge-std/src/\n");
  writeFileSync(join(dir, TARGET_PATH), source);
  copyFileSync(HARNESS_SOURCE, join(dir, HARNESS_PATH));
  for (const f of findings) {
    if (f.testSource === undefined) continue;
    if (!FINDING_ID_PATTERN.test(f.id)) {
      throw new Error(`invalid finding id for sandbox path: ${f.id}`);
    }
    writeFileSync(join(dir, testPath(f.id)), f.testSource);
  }
  return dir;
}

export function removeSandbox(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

function sandboxEnv(tmpHome: string): NodeJS.ProcessEnv {
  const foundryBin = join(homedir(), ".foundry", "bin");
  return {
    PATH: [foundryBin, process.env.PATH ?? ""].join(delimiter),
    HOME: tmpHome,
    ...(process.env.SYSTEMROOT !== undefined ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
    ...(process.env.TEMP !== undefined ? { TEMP: process.env.TEMP } : {}),
    NO_COLOR: "1",
  };
}

export function runForge(dir: string, args: string[]): Promise<ForgeRun> {
  return new Promise((resolve, reject) => {
    const child = spawn("forge", args, { cwd: dir, env: sandboxEnv(dir) });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

export function forgeBuild(dir: string): Promise<ForgeRun> {
  return runForge(dir, ["build"]);
}

/** Finding ids whose test file is mentioned in compiler output. */
export function findingsInCompilerOutput(output: string, findings: Finding[]): string[] {
  return findings.filter((f) => output.includes(testPath(f.id))).map((f) => f.id);
}

interface ForgeJsonTest {
  status?: string;
  reason?: string | null;
  counterexample?: unknown;
}

interface ForgeJsonSuite {
  test_results?: Record<string, ForgeJsonTest>;
}

export async function forgeTest(dir: string, findings: Finding[]): Promise<{ run: ForgeRun; outcomes: TestOutcome[] }> {
  const run = await runForge(dir, ["test", "--json", "--fuzz-seed", FUZZ_SEED, "--fuzz-runs", "32"]);
  const outcomes: TestOutcome[] = [];
  if (run.timedOut) return { run, outcomes };

  const jsonStart = run.stdout.indexOf("{");
  if (jsonStart < 0) return { run, outcomes };
  const suites = JSON.parse(run.stdout.slice(jsonStart)) as Record<string, ForgeJsonSuite>;

  const byContract = new Map(findings.map((f) => [testContractName(f.id), f.id]));
  for (const [suiteKey, suite] of Object.entries(suites)) {
    const contractName = suiteKey.slice(suiteKey.lastIndexOf(":") + 1);
    const findingId = byContract.get(contractName);
    if (findingId === undefined) continue;
    for (const [test, result] of Object.entries(suite.test_results ?? {})) {
      const outcome: TestOutcome = { findingId, test, passed: result.status === "Success" };
      if (result.reason) outcome.reason = result.reason;
      if (result.counterexample) outcome.counterexample = JSON.stringify(result.counterexample);
      outcomes.push(outcome);
    }
  }
  return { run, outcomes };
}
