import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { RULE_TYPES, type RuleType } from "@firewall/shared";
import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  encodeFunctionData,
  formatEther,
  http,
  parseEther,
  type Abi,
  type Address,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { avalancheFuji } from "viem/chains";
import { z } from "zod";
import type { ProofEvent } from "../src/prove.js";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DEFAULT_FUJI_DEPLOYMENTS = join(REPO_ROOT, "contracts", "deployments", "fuji.json");
const DEFAULT_LOCAL_DEPLOYMENTS = join(REPO_ROOT, "contracts", "deployments", "anvil-43113.local.json");
const DEFAULT_FUJI_RPC = "https://api.avax-test.network/ext/bc/C/rpc";

const DEMO_VALUE = parseEther("0.01");
const RESET_VALUE = parseEther("0.05");
const PROTECTED_GAS_LIMIT = 1_000_000n;

const AddressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/) as z.ZodType<Address>;
const RelPathSchema = z.string().min(1).refine((p) => !isAbsolute(p) && !p.includes("\0"), {
  message: "abi path must be a relative path",
});

const DeploymentFileSchema = z.object({
  local: z.boolean().optional(),
  chainId: z.number().int().positive(),
  rpcUrl: z.string().url().optional(),
  admin: AddressSchema,
  operator: AddressSchema,
  zeroRulesProxy: AddressSchema,
  protectedProxy: AddressSchema,
  zeroRulesActor: AddressSchema,
  protectedActor: AddressSchema,
  abis: z.object({
    SampleBank: RelPathSchema,
    FirewallProxy: RelPathSchema,
    DemoActor: RelPathSchema,
  }),
});

type DeploymentFile = z.infer<typeof DeploymentFileSchema>;

export interface BankBalance {
  address: Address;
  balanceWei: string;
}

export interface DemoBalances {
  local: boolean;
  chainId: number;
  unprotected: BankBalance;
  protected: BankBalance;
}

export interface DemoRunResult {
  /** True when the unprotected bank was refilled before the attack. */
  refilled: boolean;
  unprotected: "drained" | "failed";
  protected: "blocked" | "failed";
  ruleType?: RuleType;
}

export interface DemoController {
  readonly local: boolean;
  readonly rpcUrl: string;
  /** Refills the unprotected bank first if it holds < 0.05 AVAX; never resets afterwards. */
  run(onEvent: (event: ProofEvent) => void): Promise<DemoRunResult>;
  reset(): Promise<{ txHash: `0x${string}`; balanceWei: string }>;
  readBalances(): Promise<DemoBalances>;
}

export interface DemoOverrides {
  deploymentsPath?: string;
  rpcUrl?: string;
  privateKey?: `0x${string}`;
}

export function classifyProtectedOutcome(
  reverted: boolean,
  ruleType: RuleType | undefined,
): "blocked" | "failed" {
  return reverted && ruleType !== undefined ? "blocked" : "failed";
}

function resolveDeploymentsPath(override?: string): string | null {
  if (override !== undefined && override.trim() !== "") return override;
  const fromEnv = process.env.DEMO_DEPLOYMENTS_PATH;
  if (fromEnv !== undefined && fromEnv.trim() !== "") return fromEnv;
  if (existsSync(DEFAULT_FUJI_DEPLOYMENTS)) return DEFAULT_FUJI_DEPLOYMENTS;
  if (existsSync(DEFAULT_LOCAL_DEPLOYMENTS)) return DEFAULT_LOCAL_DEPLOYMENTS;
  return null;
}

function loadDeployment(overrides?: DemoOverrides): DeploymentFile | null {
  const deploymentsPath = resolveDeploymentsPath(overrides?.deploymentsPath);
  if (deploymentsPath === null || !existsSync(deploymentsPath)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(deploymentsPath, "utf8")) as unknown;
  } catch (err) {
    console.error("[defender] invalid deployment JSON:", err);
    return null;
  }
  const parsed = DeploymentFileSchema.safeParse(raw);
  if (!parsed.success) {
    console.error("[defender] deployment schema failed:", parsed.error.message);
    return null;
  }
  return parsed.data;
}

function resolveRpcUrl(deployment: DeploymentFile, overrides?: DemoOverrides): string {
  return overrides?.rpcUrl ?? process.env.DEMO_RPC_URL ?? deployment.rpcUrl ?? DEFAULT_FUJI_RPC;
}

function chainFor(deployment: DeploymentFile, rpcUrl: string) {
  return {
    ...avalancheFuji,
    id: deployment.chainId,
    rpcUrls: { default: { http: [rpcUrl] } },
  };
}

/** Resolve a deployment-relative ABI path strictly under REPO_ROOT. */
function resolveInsideRepo(relPath: string): string {
  const resolved = resolve(REPO_ROOT, normalize(relPath));
  const rel = relative(REPO_ROOT, resolved);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error("ABI path escapes repository root");
  }
  return resolved;
}

function loadAbi(relPath: string): Abi {
  const abs = resolveInsideRepo(relPath);
  const raw = JSON.parse(readFileSync(abs, "utf8")) as { abi: Abi };
  return raw.abi;
}

function avax(wei: bigint): string {
  return `${formatEther(wei)} AVAX`;
}

async function fetchBalances(
  publicClient: PublicClient,
  deployment: DeploymentFile,
): Promise<DemoBalances> {
  const [unprotectedWei, protectedWei] = await Promise.all([
    publicClient.getBalance({ address: deployment.zeroRulesProxy }),
    publicClient.getBalance({ address: deployment.protectedProxy }),
  ]);
  return {
    local: deployment.local === true,
    chainId: deployment.chainId,
    unprotected: { address: deployment.zeroRulesProxy, balanceWei: unprotectedWei.toString() },
    protected: { address: deployment.protectedProxy, balanceWei: protectedWei.toString() },
  };
}

/**
 * Reads both demo bank balances from the chain. Needs no wallet key, so it works
 * for page loads even when the demo operator is not configured. Returns null when
 * no deployments file exists.
 */
export async function readDemoBalances(overrides?: DemoOverrides): Promise<DemoBalances | null> {
  const deployment = loadDeployment(overrides);
  if (deployment === null) return null;
  const rpcUrl = resolveRpcUrl(deployment, overrides);
  const publicClient = createPublicClient({
    chain: chainFor(deployment, rpcUrl),
    transport: http(rpcUrl),
  }) as PublicClient;
  return fetchBalances(publicClient, deployment);
}

function extractRevertData(error: unknown, depth = 0): `0x${string}` | undefined {
  if (depth > 8 || typeof error !== "object" || error === null) return undefined;
  const record = error as Record<string, unknown>;
  for (const key of ["data", "raw"]) {
    const val = record[key];
    if (typeof val === "string" && /^0x[0-9a-fA-F]{8,}$/.test(val)) {
      return val as `0x${string}`;
    }
    if (typeof val === "object" && val !== null) {
      const nested = extractRevertData(val, depth + 1);
      if (nested !== undefined) return nested;
    }
  }
  return extractRevertData(record.cause, depth + 1);
}

function decodeFirewallBlocked(firewallAbi: Abi, error: unknown): RuleType | undefined {
  const revertData = extractRevertData(error);
  if (revertData === undefined) return undefined;
  try {
    const decoded = decodeErrorResult({ abi: firewallAbi, data: revertData });
    if (decoded.errorName !== "FirewallBlocked" || !Array.isArray(decoded.args)) return undefined;
    return RULE_TYPES[Number(decoded.args[0])];
  } catch {
    return undefined;
  }
}

/**
 * Loads the live demo controller from `contracts/deployments/fuji.json` (or local Anvil
 * deployment when enabled). Returns null when no demo wallet/config is active.
 */
export function loadDemoController(overrides?: DemoOverrides): DemoController | null {
  const loaded = loadDeployment(overrides);
  if (loaded === null) return null;
  const deployment: DeploymentFile = loaded;

  const isLocal = deployment.local === true;
  const rawKey = overrides?.privateKey ?? process.env.DEMO_OPERATOR_PRIVATE_KEY;

  let account: ReturnType<typeof privateKeyToAccount> | Address;
  if (rawKey !== undefined && rawKey.trim() !== "") {
    const key = rawKey.trim() as `0x${string}`;
    const localAcc = privateKeyToAccount(key);
    if (localAcc.address.toLowerCase() !== deployment.operator.toLowerCase()) {
      throw new Error(
        `DEMO_OPERATOR_PRIVATE_KEY address ${localAcc.address} does not match operator ${deployment.operator}`,
      );
    }
    if (localAcc.address.toLowerCase() === deployment.admin.toLowerCase()) {
      throw new Error("Demo operator wallet must not be the admin");
    }
    account = localAcc;
  } else if (isLocal && (overrides !== undefined || process.env.DEMO_ENABLED === "1")) {
    account = deployment.operator;
  } else {
    return null;
  }

  const rpcUrl = resolveRpcUrl(deployment, overrides);
  const chain = chainFor(deployment, rpcUrl);
  const publicClient = createPublicClient({ chain, transport: http(rpcUrl) }) as PublicClient;
  const walletClient = createWalletClient({ account, chain, transport: http(rpcUrl) });
  const operatorAddress = typeof account === "string" ? account : account.address;

  const sampleBankAbi = loadAbi(deployment.abis.SampleBank);
  const firewallAbi = loadAbi(deployment.abis.FirewallProxy);
  const demoActorAbi = loadAbi(deployment.abis.DemoActor);

  async function depositIntoUnprotected(value: bigint): Promise<{ txHash: `0x${string}`; balance: bigint }> {
    const hash = await walletClient.writeContract({
      address: deployment.zeroRulesProxy,
      abi: sampleBankAbi,
      functionName: "deposit",
      value,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
      throw new Error(`Refill deposit reverted (tx ${hash})`);
    }
    const balance = await publicClient.getBalance({ address: deployment.zeroRulesProxy });
    return { txHash: hash, balance };
  }

  async function attackUnprotected(
    before: bigint,
    onEvent: (event: ProofEvent) => void,
  ): Promise<DemoRunResult["unprotected"]> {
    onEvent({
      agent: "defender",
      target: "unprotected",
      status: "running",
      balanceWei: before.toString(),
      message: `Sending the reentrancy attack (0.01 AVAX) to the unprotected bank holding ${avax(before)}`,
    });

    const hash = await walletClient.writeContract({
      address: deployment.zeroRulesActor,
      abi: demoActorAbi,
      functionName: "run",
      value: DEMO_VALUE,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    const after = await publicClient.getBalance({ address: deployment.zeroRulesProxy });
    // The attacker deposited DEMO_VALUE itself, so any drop below `before` is other users' money.
    const drained = receipt.status === "success" && after < before;

    onEvent({
      agent: "defender",
      target: "unprotected",
      status: drained ? "drained" : "failed",
      balanceWei: after.toString(),
      txHash: hash,
      message: drained
        ? `DRAINED: unprotected bank went from ${avax(before)} to ${avax(after)}`
        : receipt.status !== "success"
          ? `Unprotected attack transaction reverted; bank still holds ${avax(after)}`
          : `Unprotected attack did not drain the bank; it still holds ${avax(after)}`,
    });
    return drained ? "drained" : "failed";
  }

  async function attackProtected(
    onEvent: (event: ProofEvent) => void,
  ): Promise<{ status: DemoRunResult["protected"]; ruleType?: RuleType }> {
    const before = await publicClient.getBalance({ address: deployment.protectedProxy });
    onEvent({
      agent: "defender",
      target: "protected",
      status: "running",
      balanceWei: before.toString(),
      message: `Sending the same attack (0.01 AVAX) to the firewall-protected bank holding ${avax(before)}`,
    });

    const callArgs = {
      account: operatorAddress,
      to: deployment.protectedActor,
      data: encodeFunctionData({ abi: demoActorAbi, functionName: "run" }),
      value: DEMO_VALUE,
    } as const;

    let simulatedRule: RuleType | undefined;
    try {
      await publicClient.call(callArgs);
    } catch (err) {
      simulatedRule = decodeFirewallBlocked(firewallAbi, err);
    }

    // Fixed gas skips estimation, so the reverting attack is still mined and gets a real tx hash.
    const hash = await walletClient.writeContract({
      address: deployment.protectedActor,
      abi: demoActorAbi,
      functionName: "run",
      value: DEMO_VALUE,
      gas: PROTECTED_GAS_LIMIT,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    const after = await publicClient.getBalance({ address: deployment.protectedProxy });
    const reverted = receipt.status === "reverted";

    let ruleType: RuleType | undefined;
    if (reverted) {
      try {
        await publicClient.call({ ...callArgs, blockNumber: receipt.blockNumber - 1n });
      } catch (err) {
        ruleType = decodeFirewallBlocked(firewallAbi, err);
      }
      // Non-archive RPCs may not serve the parent block state; the pre-send simulation ran on the same state.
      ruleType ??= simulatedRule;
    }

    if (classifyProtectedOutcome(reverted, ruleType) === "blocked" && ruleType !== undefined) {
      onEvent({
        agent: "defender",
        target: "protected",
        status: "blocked",
        ruleType,
        balanceWei: after.toString(),
        txHash: hash,
        message: `BLOCKED by firewall rule ${ruleType}: protected bank still holds ${avax(after)}`,
      });
      return { status: "blocked", ruleType };
    }

    onEvent({
      agent: "defender",
      target: "protected",
      status: "failed",
      balanceWei: after.toString(),
      txHash: hash,
      message: reverted
        ? `Protected attack reverted, but not with FirewallBlocked; bank holds ${avax(after)}`
        : `Protected attack was NOT blocked; bank holds ${avax(after)} (was ${avax(before)})`,
    });
    return { status: "failed" };
  }

  return {
    local: isLocal,
    rpcUrl,

    async run(onEvent: (event: ProofEvent) => void): Promise<DemoRunResult> {
      const emit = (event: ProofEvent): void => onEvent({ step: "live_attack", ...event });
      let unprotBefore = await publicClient.getBalance({ address: deployment.zeroRulesProxy });
      let refilled = false;

      if (unprotBefore < RESET_VALUE) {
        emit({
          agent: "defender",
          target: "unprotected",
          status: "running",
          balanceWei: unprotBefore.toString(),
          message: `Unprotected bank holds only ${avax(unprotBefore)}; refilling it to 0.05 AVAX before the attack`,
        });
        const refill = await depositIntoUnprotected(RESET_VALUE - unprotBefore);
        unprotBefore = refill.balance;
        refilled = true;
        emit({
          agent: "defender",
          target: "unprotected",
          status: "running",
          balanceWei: refill.balance.toString(),
          txHash: refill.txHash,
          message: `Refilled unprotected bank to ${avax(refill.balance)}`,
        });
      }

      const unprotected = await attackUnprotected(unprotBefore, emit);
      const prot = await attackProtected(emit);

      return {
        refilled,
        unprotected,
        protected: prot.status,
        ...(prot.ruleType !== undefined ? { ruleType: prot.ruleType } : {}),
      };
    },

    async reset(): Promise<{ txHash: `0x${string}`; balanceWei: string }> {
      const { txHash, balance } = await depositIntoUnprotected(RESET_VALUE);
      return { txHash, balanceWei: balance.toString() };
    },

    readBalances(): Promise<DemoBalances> {
      return fetchBalances(publicClient, deployment);
    },
  };
}
