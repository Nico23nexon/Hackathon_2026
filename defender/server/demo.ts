import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RULE_TYPES, type RuleType } from "@firewall/shared";
import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  encodeFunctionData,
  http,
  parseEther,
  type Abi,
  type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { avalancheFuji } from "viem/chains";
import type { ProofEvent } from "../src/prove.js";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DEFAULT_FUJI_DEPLOYMENTS = join(REPO_ROOT, "contracts", "deployments", "fuji.json");
const DEFAULT_LOCAL_DEPLOYMENTS = join(REPO_ROOT, "contracts", "deployments", "anvil-43113.local.json");
const DEFAULT_FUJI_RPC = "https://api.avax-test.network/ext/bc/C/rpc";

const DEMO_VALUE = parseEther("0.01");
const RESET_VALUE = parseEther("0.05");
const PROTECTED_GAS_LIMIT = 1_000_000n;

interface DeploymentFile {
  local?: boolean;
  chainId: number;
  rpcUrl?: string;
  admin: Address;
  operator: Address;
  zeroRulesProxy: Address;
  protectedProxy: Address;
  zeroRulesActor: Address;
  protectedActor: Address;
  abis: {
    SampleBank: string;
    FirewallProxy: string;
    DemoActor: string;
  };
}

export interface DemoController {
  readonly local: boolean;
  readonly rpcUrl: string;
  run(onEvent: (event: ProofEvent) => void): Promise<void>;
  reset(): Promise<{ txHash: `0x${string}`; balanceWei: string }>;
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

function loadAbi(relPath: string): Abi {
  const raw = JSON.parse(readFileSync(join(REPO_ROOT, relPath), "utf8")) as { abi: Abi };
  return raw.abi;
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

/**
 * Loads the live demo controller from `contracts/deployments/fuji.json` (or local Anvil
 * deployment when enabled). Returns null when no demo wallet/config is active.
 */
export function loadDemoController(overrides?: DemoOverrides): DemoController | null {
  const deploymentsPath = resolveDeploymentsPath(overrides?.deploymentsPath);
  if (deploymentsPath === null || !existsSync(deploymentsPath)) return null;

  const deployment = JSON.parse(readFileSync(deploymentsPath, "utf8")) as DeploymentFile;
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

  const rpcUrl = overrides?.rpcUrl ?? process.env.DEMO_RPC_URL ?? deployment.rpcUrl ?? DEFAULT_FUJI_RPC;
  const chain = {
    ...avalancheFuji,
    id: deployment.chainId,
    rpcUrls: { default: { http: [rpcUrl] } },
  };
  const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
  const walletClient = createWalletClient({ account, chain, transport: http(rpcUrl) });
  const operatorAddress = typeof account === "string" ? account : account.address;

  const sampleBankAbi = loadAbi(deployment.abis.SampleBank);
  const firewallAbi = loadAbi(deployment.abis.FirewallProxy);
  const demoActorAbi = loadAbi(deployment.abis.DemoActor);

  async function reset(): Promise<{ txHash: `0x${string}`; balanceWei: string }> {
    const hash = await walletClient.writeContract({
      address: deployment.zeroRulesProxy,
      abi: sampleBankAbi,
      functionName: "deposit",
      value: RESET_VALUE,
    });
    await publicClient.waitForTransactionReceipt({ hash });
    const balance = await publicClient.getBalance({ address: deployment.zeroRulesProxy });
    return { txHash: hash, balanceWei: balance.toString() };
  }

  return {
    local: isLocal,
    rpcUrl,
    reset,
    async run(onEvent: (event: ProofEvent) => void): Promise<void> {
      let [unprotInitial, protInitial] = await Promise.all([
        publicClient.getBalance({ address: deployment.zeroRulesProxy }),
        publicClient.getBalance({ address: deployment.protectedProxy }),
      ]);

      if (unprotInitial < RESET_VALUE) {
        onEvent({
          agent: "defender",
          target: "unprotected",
          status: "running",
          balanceWei: unprotInitial.toString(),
          message: "Unprotected bank below 0.05 AVAX — resetting with 0.05 AVAX deposit",
        });
        const resetRes = await reset();
        unprotInitial = BigInt(resetRes.balanceWei);
        onEvent({
          agent: "defender",
          target: "unprotected",
          status: "running",
          balanceWei: resetRes.balanceWei,
          txHash: resetRes.txHash,
          message: "Reset unprotected bank to 0.05 AVAX",
        });
      }

      if (unprotInitial === 0n) {
        onEvent({
          agent: "defender",
          target: "unprotected",
          status: "failed",
          balanceWei: "0",
          message: "Unprotected bank is empty before demo run",
        });
        return;
      }

      onEvent({
        agent: "defender",
        target: "unprotected",
        status: "running",
        balanceWei: unprotInitial.toString(),
        message: "Sending 0.01 AVAX via DemoActor.run() to unprotected bank",
      });
      onEvent({
        agent: "defender",
        target: "protected",
        status: "running",
        balanceWei: protInitial.toString(),
        message: "Sending 0.01 AVAX via DemoActor.run() to protected bank",
      });

      const unprotHash = await walletClient.writeContract({
        address: deployment.zeroRulesActor,
        abi: demoActorAbi,
        functionName: "run",
        value: DEMO_VALUE,
      });
      await publicClient.waitForTransactionReceipt({ hash: unprotHash });
      const unprotAfter = await publicClient.getBalance({ address: deployment.zeroRulesProxy });

      const drained = unprotInitial > 0n && unprotAfter === 0n;
      onEvent({
        agent: "defender",
        target: "unprotected",
        status: drained ? "drained" : "failed",
        balanceWei: unprotAfter.toString(),
        txHash: unprotHash,
        message: drained
          ? "Unprotected bank drained to 0 wei"
          : `Unprotected run finished with ${unprotAfter.toString()} wei`,
      });

      let ruleType: RuleType | undefined;
      try {
        await publicClient.call({
          account: operatorAddress,
          to: deployment.protectedActor,
          data: encodeFunctionData({ abi: demoActorAbi, functionName: "run" }),
          value: DEMO_VALUE,
        });
      } catch (err) {
        const revertData = extractRevertData(err);
        if (revertData !== undefined) {
          try {
            const decoded = decodeErrorResult({ abi: firewallAbi, data: revertData });
            if (decoded.errorName === "FirewallBlocked" && Array.isArray(decoded.args)) {
              ruleType = RULE_TYPES[Number(decoded.args[0])];
            }
          } catch {
            // Non-FirewallBlocked revert data.
          }
        }
      }

      const protHash = await walletClient.writeContract({
        address: deployment.protectedActor,
        abi: demoActorAbi,
        functionName: "run",
        value: DEMO_VALUE,
        gas: PROTECTED_GAS_LIMIT,
      });
      const protReceipt = await publicClient.waitForTransactionReceipt({ hash: protHash });
      const protAfter = await publicClient.getBalance({ address: deployment.protectedProxy });
      const status = classifyProtectedOutcome(protReceipt.status === "reverted", ruleType);

      onEvent({
        agent: "defender",
        target: "protected",
        status,
        ...(ruleType !== undefined ? { ruleType } : {}),
        balanceWei: protAfter.toString(),
        txHash: protHash,
        message:
          status === "blocked"
            ? `Protected bank blocked attack (${ruleType})`
            : protReceipt.status === "reverted"
              ? "Protected transaction reverted without FirewallBlocked"
              : `Protected transaction did not revert (${protAfter.toString()} wei)`,
      });
    },
  };
}
