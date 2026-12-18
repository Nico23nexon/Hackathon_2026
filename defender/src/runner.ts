import { execFile } from "node:child_process";
import { access, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RULE_TYPES,
  RuleSchema,
  TestResultSchema,
  type Rule,
  type TestResult,
} from "@firewall/shared";
import { getAddress } from "viem";
import { FINDING_ID_PATTERN, HARNESS_PATH, TARGET_PATH, testPath } from "./sandbox-layout.js";

export interface RunTestInput {
  source: string;
  testSource: string;
  findingId: string;
  property: string;
  /** undefined = plain (FirewallProxy with zero rules). Rule[] = FirewallProxy with those rules enabled. */
  rules?: Rule[];
  /** When aborted, pending forge child processes are killed. */
  signal?: AbortSignal;
}

const TIMEOUT_MS = 60_000;
const MAX_BUFFER_BYTES = 16 * 1024 * 1024;
const MAX_UINT256 = (1n << 256n) - 1n;
const FUZZ_SEED = "0x46495245";
const VM_ADDRESS = "0x7109709ecfa91a80626ff3989d68f67f5b1dd12d";

const FORBIDDEN_CHEATCODES =
  /\bvm\s*\.\s*(ffi|tryFfi|env\w*|setEnv|\w*File\w*|readDir|readLine|writeLine|fsMetadata|projectRoot|exists|isDir|isFile|\w*Fork\w*|rpc\w*|makePersistent|\w*[bB]roadcast\w*|etch|sleep|unixTime|prompt)\b/;

const FORBIDDEN_SANDBOX_PATTERNS: Array<[RegExp, string]> = [
  [FORBIDDEN_CHEATCODES, "forbidden vm cheatcode"],
  [/\b(Vm|VmSafe)\s*(constant|immutable|private|internal|public| )\s*\w+\s*=/, "Vm/VmSafe aliasing"],
  [/hevm\s+cheat\s+code/i, "hevm cheat code"],
  [new RegExp(VM_ADDRESS, "i"), "Foundry cheatcode address"],
];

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

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FIREWALL_PROXY_PATH = join(REPO_ROOT, "contracts", "src", "FirewallProxy.sol");
const FORGE_STD_PATH = join(REPO_ROOT, "lib", "forge-std");
/** Host svm caches, relative to HOME. Linux: ~/.local/share/svm. macOS: ~/Library/Application Support/svm or ~/.svm. */
const SVM_HOME_RELATIVE_PATHS = [
  [".local", "share", "svm"],
  ["Library", "Application Support", "svm"],
  [".svm"],
] as const;

async function linkExistingSvmCache(tmpHome: string): Promise<void> {
  const hostHome = homedir();
  for (const parts of SVM_HOME_RELATIVE_PATHS) {
    const hostPath = join(hostHome, ...parts);
    try {
      await access(hostPath);
    } catch {
      continue;
    }
    const destPath = join(tmpHome, ...parts);
    await mkdir(dirname(destPath), { recursive: true });
    try {
      await symlink(hostPath, destPath, "junction");
    } catch {
      // Offline compile will fail clearly if svm is unavailable.
    }
  }
}

function makeResult(
  input: RunTestInput,
  held: boolean,
  runs: number,
  detail?: string,
): TestResult {
  return TestResultSchema.parse({
    findingId: input.findingId,
    property: input.property,
    held,
    runs,
    ...(detail !== undefined ? { detail } : {}),
  });
}

function ruleIndex(type: Rule["type"]): number {
  return RULE_TYPES.indexOf(type);
}

function assertUint256(value: string, label: string): void {
  const n = BigInt(value);
  if (n < 0n || n > MAX_UINT256) {
    throw new Error(`${label} out of uint256 range: ${value}`);
  }
}

function buildRuleSetupLines(rules: readonly Rule[]): string[] {
  const lines: string[] = [];
  for (const rule of rules) {
    switch (rule.type) {
      case "NO_REENTRANCY":
        lines.push(`        proxy.firewallSetRuleEnabled(${ruleIndex(rule.type)}, true);`);
        break;
      case "MAX_OUTFLOW_PER_TX":
        assertUint256(rule.maxWei, "maxWei");
        lines.push(`        proxy.firewallSetMaxOutflowPerTx(${rule.maxWei});`);
        lines.push(`        proxy.firewallSetRuleEnabled(${ruleIndex(rule.type)}, true);`);
        break;
      case "MAX_OUTFLOW_PER_WINDOW":
        assertUint256(rule.maxWei, "maxWei");
        lines.push(`        proxy.firewallSetMaxOutflowPerWindow(${rule.maxWei}, ${rule.windowSeconds});`);
        lines.push(`        proxy.firewallSetRuleEnabled(${ruleIndex(rule.type)}, true);`);
        break;
      case "CALLER_OUTFLOW_LIMIT":
        lines.push(`        proxy.firewallSetRuleEnabled(${ruleIndex(rule.type)}, true);`);
        break;
      case "RESTRICTED_FUNCTION": {
        lines.push("        {");
        lines.push(`            address[] memory allowed = new address[](${rule.allowed.length});`);
        rule.allowed.forEach((addr, idx) => {
          lines.push(`            allowed[${idx}] = ${getAddress(addr)};`);
        });
        lines.push(`            proxy.firewallSetRestrictedFunction(bytes4(${rule.selector}), allowed);`);
        lines.push("        }");
        lines.push(`        proxy.firewallSetRuleEnabled(${ruleIndex(rule.type)}, true);`);
        break;
      }
    }
  }
  return lines;
}

function renderHarness(rules: readonly Rule[]): string {
  const setupLines = buildRuleSetupLines(rules);
  const setupBlock = setupLines.length > 0 ? `\n${setupLines.join("\n")}` : "";
  return `// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {FirewallProxy} from "../src/FirewallProxy.sol";

abstract contract Harness is Test {
    function deployTarget(bytes memory creationCode, bytes memory initData) internal returns (address target) {
        address impl;
        assembly {
            impl := create(0, add(creationCode, 0x20), mload(creationCode))
        }
        require(impl != address(0), "Harness: deploy failed");
        FirewallProxy proxy = new FirewallProxy(impl, address(this), initData);${setupBlock}
        return address(proxy);
    }

    function deployReentrantCaller(address target, bytes memory secondCall) internal returns (ReentrantCaller) {
        return new ReentrantCaller(target, secondCall);
    }
}

/// @dev Generic reentrancy test helper: runs a funded setup call, then a second call,
///      and repeats the second call from receive() up to 20 times, catching inner reverts.
contract ReentrantCaller {
    uint256 public constant MAX_HOPS = 20;

    address public immutable target;
    bytes public secondCall;
    uint256 public hops;
    bool private active;

    constructor(address target_, bytes memory secondCall_) {
        target = target_;
        secondCall = secondCall_;
    }

    function execute(bytes calldata setupCall) external payable {
        hops = 0;
        if (setupCall.length > 0 || msg.value > 0) {
            (bool ok, bytes memory ret) = target.call{value: msg.value}(setupCall);
            if (!ok) {
                assembly {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
        }
        active = true;
        (bool ok2, bytes memory ret2) = target.call(secondCall);
        active = false;
        if (!ok2) {
            assembly {
                revert(add(ret2, 0x20), mload(ret2))
            }
        }
    }

    receive() external payable {
        if (!active || hops >= MAX_HOPS) return;
        hops += 1;
        (bool ok,) = target.call(secondCall);
        ok;
    }
}
`;
}

function sandboxEnv(tmpHome: string): NodeJS.ProcessEnv {
  const foundryBin = join(homedir(), ".foundry", "bin");
  return {
    PATH: [foundryBin, process.env.PATH ?? ""].join(delimiter),
    // Never point forge at the real user home (keystores, config).
    HOME: tmpHome,
    ...(process.env.SYSTEMROOT !== undefined ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
    ...(process.env.TEMP !== undefined ? { TEMP: process.env.TEMP } : {}),
    NO_COLOR: "1",
  };
}

interface ExecOutcome {
  stdout: string;
  stderr: string;
  killed: boolean;
  spawnError?: string;
}

function runForgeJson(cwd: string, matchPath: string, signal?: AbortSignal): Promise<ExecOutcome> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ stdout: "", stderr: "", killed: true, spawnError: "aborted" });
      return;
    }
    execFile(
      "forge",
      ["test", "--json", "--offline", "--fuzz-seed", FUZZ_SEED, "--match-path", matchPath],
      {
        cwd,
        env: sandboxEnv(cwd),
        timeout: TIMEOUT_MS,
        killSignal: "SIGKILL",
        maxBuffer: MAX_BUFFER_BYTES,
        ...(signal !== undefined ? { signal } : {}),
      },
      (err, stdout, stderr) => {
        const execErr = err as (NodeJS.ErrnoException & { killed?: boolean; code?: string | number }) | null;
        if (signal?.aborted || execErr?.name === "AbortError") {
          resolve({ stdout, stderr, killed: true, spawnError: "aborted" });
          return;
        }
        if (execErr && execErr.code !== undefined && typeof execErr.code === "string") {
          resolve({
            stdout,
            stderr,
            killed: Boolean(execErr.killed),
            spawnError: execErr.message,
          });
          return;
        }
        resolve({
          stdout,
          stderr,
          killed: Boolean(execErr?.killed),
        });
      },
    );
  });
}

function findForbiddenSandbox(text: string): string | null {
  for (const [pattern, label] of FORBIDDEN_SANDBOX_PATTERNS) {
    const match = pattern.exec(text);
    if (match !== null) return `${label}: ${match[0]}`;
  }
  return null;
}

interface ForgeTestEntry {
  status?: string;
  reason?: string | null;
  counterexample?: unknown;
  kind?: {
    Fuzz?: { runs?: number };
    Invariant?: { runs?: number };
  };
}

interface ForgeSuite {
  test_results?: Record<string, ForgeTestEntry>;
}

function parseForgeOutput(input: RunTestInput, outcome: ExecOutcome): TestResult {
  if (outcome.killed) {
    return makeResult(input, false, 0, "TIMEOUT: exceeded 60s");
  }
  if (outcome.spawnError !== undefined) {
    return makeResult(input, false, 0, `RUNNER_ERROR: ${outcome.spawnError}`);
  }

  const jsonStart = outcome.stdout.indexOf("{");
  if (jsonStart < 0) {
    const raw = (outcome.stderr || outcome.stdout).trim();
    return makeResult(input, false, 0, `COMPILE_ERROR: ${raw.slice(-800)}`);
  }

  let suites: Record<string, ForgeSuite>;
  try {
    suites = JSON.parse(outcome.stdout.slice(jsonStart)) as Record<string, ForgeSuite>;
  } catch {
    const raw = (outcome.stderr || outcome.stdout).trim();
    return makeResult(input, false, 0, `COMPILE_ERROR: ${raw.slice(-800)}`);
  }

  const entries: Array<[string, ForgeTestEntry]> = [];
  for (const suite of Object.values(suites)) {
    for (const [name, entry] of Object.entries(suite.test_results ?? {})) {
      entries.push([name, entry]);
    }
  }

  if (entries.length === 0) {
    const raw = (outcome.stderr || outcome.stdout).trim();
    return makeResult(
      input,
      false,
      0,
      raw.length > 0 ? `COMPILE_ERROR: ${raw.slice(-800)}` : "NO_TESTS_RUN",
    );
  }

  let runs = 0;
  const failures: string[] = [];
  for (const [name, entry] of entries) {
    runs += entry.kind?.Fuzz?.runs ?? entry.kind?.Invariant?.runs ?? 1;
    if (entry.status !== "Success") {
      const reason = entry.reason ?? "failed";
      const cex =
        entry.counterexample !== null && entry.counterexample !== undefined
          ? ` ${JSON.stringify(entry.counterexample)}`
          : "";
      failures.push(`${name}: ${reason}${cex}`);
    }
  }

  if (failures.length === 0) {
    return makeResult(input, true, runs);
  }
  return makeResult(input, false, runs, failures.join("; ").slice(0, 500));
}

/**
 * Runs a single property or normal-use Foundry test in an isolated temp workspace.
 * Plain mode (`rules === undefined`) deploys through FirewallProxy with zero rules;
 * protected mode (`rules` provided) enables each rule on the proxy.
 */
export async function runTest(input: RunTestInput): Promise<TestResult> {
  if (!FINDING_ID_PATTERN.test(input.findingId)) {
    return makeResult(input, false, 0, `INVALID_FINDING_ID: ${input.findingId}`);
  }
  if (input.testSource.trim() === "") {
    return makeResult(input, false, 0, "NO_TEST_SOURCE");
  }

  if (input.signal?.aborted) {
    return makeResult(input, false, 0, "TIMEOUT: aborted");
  }

  const rules = input.rules !== undefined ? RuleSchema.array().parse(input.rules) : [];
  const forbidden =
    findForbiddenSandbox(input.source) ?? findForbiddenSandbox(input.testSource);
  if (forbidden !== null) {
    return makeResult(input, false, 0, `FORBIDDEN_CHEATCODE: ${forbidden}`);
  }

  const proxySource = await readFile(FIREWALL_PROXY_PATH, "utf8");
  const extraRules = rules.filter((r) => r.type !== "NO_REENTRANCY");
  if (extraRules.length > 0 && !proxySource.includes("firewallSetMaxOutflowPerTx")) {
    const types = [...new Set(extraRules.map((r) => r.type))].join(", ");
    return makeResult(input, false, 0, `UNSUPPORTED_RULE: ${types}`);
  }

  const harnessSource = renderHarness(rules);
  const tmp = await mkdtemp(join(tmpdir(), "defender-"));
  const testRelPath = testPath(input.findingId);

  try {
    await mkdir(join(tmp, "src"));
    await mkdir(join(tmp, "test"));
    await mkdir(join(tmp, "lib"));
    // Keep HOME isolated, but reuse the host svm solc cache for offline compiles.
    await linkExistingSvmCache(tmp);

    try {
      await symlink(FORGE_STD_PATH, join(tmp, "lib", "forge-std"), "junction");
    } catch {
      await cp(FORGE_STD_PATH, join(tmp, "lib", "forge-std"), { recursive: true });
    }

    await writeFile(join(tmp, "foundry.toml"), FOUNDRY_TOML, "utf8");
    await writeFile(join(tmp, "remappings.txt"), "forge-std/=lib/forge-std/src/\n", "utf8");
    await writeFile(join(tmp, TARGET_PATH), input.source, "utf8");
    await writeFile(join(tmp, "src", "FirewallProxy.sol"), proxySource, "utf8");
    await writeFile(join(tmp, HARNESS_PATH), harnessSource, "utf8");
    await writeFile(join(tmp, testRelPath), input.testSource, "utf8");

    const outcome = await runForgeJson(tmp, testRelPath, input.signal);
    return parseForgeOutput(input, outcome);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
