import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RunEventSchema, type RunEvent } from "@firewall/shared";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  http,
  parseEther,
  type Abi,
  type Address,
} from "viem";
import { avalancheFuji } from "viem/chains";
import { mockPickRules, mockWriteProperties } from "./agents.js";
import { createApp } from "./app.js";
import { classifyProtectedOutcome, loadDemoController } from "./demo.js";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const LOCAL_DEPLOYMENTS_PATH = join(REPO_ROOT, "contracts", "deployments", "anvil-43113.local.json");
const ANVIL_PORT = 18547;
const RPC_URL = `http://127.0.0.1:${ANVIL_PORT}`;
const DEPLOYER: Address = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const OPERATOR: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

interface ForgeArtifact {
  abi: Abi;
  bytecode: { object: `0x${string}` };
}

function readArtifact(relPath: string): ForgeArtifact {
  return JSON.parse(readFileSync(join(REPO_ROOT, relPath), "utf8")) as ForgeArtifact;
}

async function waitForAnvil(rpcUrl: string): Promise<void> {
  const client = createPublicClient({ transport: http(rpcUrl) });
  for (let i = 0; i < 40; i++) {
    try {
      const id = await client.getChainId();
      if (id === 43113) return;
    } catch {
      // Wait for anvil startup.
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for anvil");
}

async function deployLocalDemo(rpcUrl: string): Promise<void> {
  const localFile = JSON.parse(readFileSync(LOCAL_DEPLOYMENTS_PATH, "utf8")) as {
    admin: Address;
    operator: Address;
    implementation: Address;
    zeroRulesProxy: Address;
    protectedProxy: Address;
    zeroRulesActor: Address;
    protectedActor: Address;
    abis: { SampleBank: string; FirewallProxy: string; DemoActor: string };
  };

  assert.equal(localFile.admin.toLowerCase(), DEPLOYER.toLowerCase());
  assert.equal(localFile.operator.toLowerCase(), OPERATOR.toLowerCase());

  const bankArt = readArtifact(localFile.abis.SampleBank);
  const proxyArt = readArtifact(localFile.abis.FirewallProxy);
  const actorArt = readArtifact(localFile.abis.DemoActor);

  const chain = { ...avalancheFuji, id: 43113, rpcUrls: { default: { http: [rpcUrl] } } };
  const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
  const walletClient = createWalletClient({ account: DEPLOYER, chain, transport: http(rpcUrl) });

  const deploy = async (abi: Abi, bytecode: `0x${string}`, args: unknown[] = []): Promise<Address> => {
    const hash = await walletClient.deployContract({ abi, bytecode, args });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    assert.ok(receipt.contractAddress, "missing deployed contract address");
    return receipt.contractAddress;
  };

  const impl = await deploy(bankArt.abi, bankArt.bytecode.object);
  const initData = encodeFunctionData({ abi: bankArt.abi, functionName: "initialize" });
  const zeroProxy = await deploy(proxyArt.abi, proxyArt.bytecode.object, [impl, DEPLOYER, initData]);
  const protProxy = await deploy(proxyArt.abi, proxyArt.bytecode.object, [impl, DEPLOYER, initData]);

  const enableHash = await walletClient.writeContract({
    address: protProxy,
    abi: proxyArt.abi,
    functionName: "firewallSetRuleEnabled",
    args: [0, true],
  });
  await publicClient.waitForTransactionReceipt({ hash: enableHash });

  const zeroActor = await deploy(actorArt.abi, actorArt.bytecode.object, [zeroProxy, OPERATOR]);
  const protActor = await deploy(actorArt.abi, actorArt.bytecode.object, [protProxy, OPERATOR]);

  for (const proxy of [zeroProxy, protProxy]) {
    const depHash = await walletClient.writeContract({
      address: proxy,
      abi: bankArt.abi,
      functionName: "deposit",
      value: parseEther("0.05"),
    });
    await publicClient.waitForTransactionReceipt({ hash: depHash });
  }

  assert.equal(impl.toLowerCase(), localFile.implementation.toLowerCase());
  assert.equal(zeroProxy.toLowerCase(), localFile.zeroRulesProxy.toLowerCase());
  assert.equal(protProxy.toLowerCase(), localFile.protectedProxy.toLowerCase());
  assert.equal(zeroActor.toLowerCase(), localFile.zeroRulesActor.toLowerCase());
  assert.equal(protActor.toLowerCase(), localFile.protectedActor.toLowerCase());
}

async function readRunEvents(app: ReturnType<typeof createApp>, runId: string): Promise<RunEvent[]> {
  const sseRes = await app.request(`/runs/${runId}/events`);
  assert.equal(sseRes.status, 200);
  const rawSse = await sseRes.text();
  return rawSse
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => RunEventSchema.parse(JSON.parse(line.slice(5).trim())));
}

async function main(): Promise<void> {
  // Unit checks for strict BLOCKED classification
  assert.equal(classifyProtectedOutcome(true, "NO_REENTRANCY"), "blocked");
  assert.equal(classifyProtectedOutcome(true, undefined), "failed");
  assert.equal(classifyProtectedOutcome(false, "NO_REENTRANCY"), "failed");
  assert.equal(classifyProtectedOutcome(false, undefined), "failed");
  console.log("ok classifyProtectedOutcome requires revert AND decoded FirewallBlocked");

  const anvilBin = join(homedir(), ".foundry", "bin", "anvil");
  const anvil = spawn(anvilBin, ["--chain-id", "43113", "--port", String(ANVIL_PORT), "--silent"], {
    stdio: "ignore",
  });

  try {
    await waitForAnvil(RPC_URL);
    await deployLocalDemo(RPC_URL);

    const demo = loadDemoController({
      deploymentsPath: LOCAL_DEPLOYMENTS_PATH,
      rpcUrl: RPC_URL,
    });
    assert.ok(demo !== null && demo.local === true);

    const app = createApp(mockWriteProperties, mockPickRules, { demo });

    // Concurrent POST /runs {} -> first gets 202, second gets 409
    const [res1, res2] = await Promise.all([
      app.request("/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      app.request("/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    ]);
    assert.equal(res1.status, 202);
    assert.equal(res2.status, 409);
    const { runId: runId1 } = (await res1.json()) as { runId: string };
    console.log("ok single-demo lock returned 409 on concurrent POST /runs {}");

    // Run 1: whole story in one stream (proof loop -> Anvil demo)
    const events1 = await readRunEvents(app, runId1);
    const plainFailIdx = events1.findIndex((e) => e.target === "unprotected" && e.status === "failed");
    const ruleIdx = events1.findIndex((e) => e.agent === "tester" && e.ruleType === "NO_REENTRANCY");
    const protHeldIdx = events1.findIndex(
      (e) => e.target === "protected" && e.status === "passed" && e.txHash === undefined,
    );
    const unprotDrainedIdx = events1.findIndex((e) => e.target === "unprotected" && e.status === "drained");
    const protBlockedIdx = events1.findIndex((e) => e.target === "protected" && e.status === "blocked");

    assert.ok(plainFailIdx >= 0, "expected plain unprotected property failure in stream");
    assert.ok(ruleIdx > plainFailIdx, "expected rule picked after plain failure");
    assert.ok(protHeldIdx > ruleIdx, "expected Foundry protected pass after rule picked");
    assert.ok(unprotDrainedIdx > protHeldIdx, "expected on-chain unprotected drain after Foundry proof");
    assert.ok(protBlockedIdx > protHeldIdx, "expected on-chain protected block after Foundry proof");

    const unprot1 = events1[unprotDrainedIdx]!;
    const prot1 = events1[protBlockedIdx]!;
    assert.ok(unprot1.txHash, "expected unprotected txHash");
    assert.equal(unprot1.balanceWei, "0");
    assert.ok(prot1.txHash, "expected protected txHash");
    assert.equal(prot1.ruleType, "NO_REENTRANCY");
    assert.equal(prot1.balanceWei, parseEther("0.05").toString());
    assert.equal(events1[events1.length - 1]!.status, "passed");
    console.log("ok run 1 streamed full story (proof -> Anvil drain & NO_REENTRANCY block)");

    // Run 2 without manual /demo/reset -> auto-resets unprotected bank from 0 to 0.05 AVAX first
    const start2 = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(start2.status, 202);
    const { runId: runId2 } = (await start2.json()) as { runId: string };
    const events2 = await readRunEvents(app, runId2);

    const resetIdx = events2.findIndex(
      (e) =>
        e.target === "unprotected" &&
        e.status === "running" &&
        e.txHash !== undefined &&
        e.balanceWei === parseEther("0.05").toString(),
    );
    const drain2Idx = events2.findIndex((e) => e.target === "unprotected" && e.status === "drained");
    assert.ok(resetIdx >= 0, "expected auto-reset event with txHash and 0.05 AVAX");
    assert.ok(drain2Idx > resetIdx, "expected drain after auto-reset");
    assert.equal(events2[drain2Idx]!.balanceWei, "0");
    assert.equal(events2[events2.length - 1]!.status, "passed");
    console.log("ok run 2 auto-reset empty unprotected bank to 0.05 AVAX before draining");

    // Manual POST /demo/reset still works once demo is idle
    const resetRes = await app.request("/demo/reset", { method: "POST" });
    assert.equal(resetRes.status, 200);
    const resetBody = (await resetRes.json()) as { txHash: string; balanceWei: string };
    assert.ok(resetBody.txHash.startsWith("0x"));
    assert.equal(resetBody.balanceWei, parseEther("0.05").toString());
    console.log("ok POST /demo/reset restored unprotected balance to 0.05 AVAX");
  } finally {
    anvil.kill("SIGKILL");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
