import assert from "node:assert/strict";
import { RunEventSchema, type RunEvent } from "@firewall/shared";
import { loadServerAgents, mockPickRules, mockWriteProperties } from "./agents.js";
import { createApp } from "./app.js";

async function runSampleStream(isMockAgents: boolean): Promise<RunEvent[]> {
  const app = createApp(mockWriteProperties, mockPickRules, { isMockAgents });
  const startRes = await app.request("/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(startRes.status, 202);
  const { runId } = (await startRes.json()) as { runId: string };
  assert.ok(typeof runId === "string" && runId.length > 0);

  const sseRes = await app.request(`/runs/${runId}/events`);
  assert.equal(sseRes.status, 200);
  const rawSse = await sseRes.text();

  const events: RunEvent[] = [];
  let eventName = "message";
  let sawDone = false;
  for (const line of rawSse.split(/\r?\n/)) {
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
      continue;
    }
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (eventName === "done") {
      sawDone = true;
      eventName = "message";
      continue;
    }
    events.push(RunEventSchema.parse(JSON.parse(payload)));
    eventName = "message";
  }
  assert.equal(sawDone, true, "SSE stream must end with event: done");
  return events;
}

async function main(): Promise<void> {
  const app = createApp(mockWriteProperties, mockPickRules, { isMockAgents: true });

  const emptySourceRes = await app.request("/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source: "" }),
  });
  assert.equal(emptySourceRes.status, 400);
  console.log("ok POST /runs empty source -> 400");

  const badTypeRes = await app.request("/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source: 123 }),
  });
  assert.equal(badTypeRes.status, 400);
  console.log("ok POST /runs bad source type -> 400");

  const missingRunRes = await app.request("/runs/does-not-exist/events");
  assert.equal(missingRunRes.status, 404);
  console.log("ok GET unknown runId -> 404");

  const mockEvents = await runSampleStream(true);
  assert.ok(mockEvents.length >= 4);
  assert.ok(mockEvents[0]!.message.includes("MOCK agents:"));
  assert.equal(mockEvents[mockEvents.length - 1]!.status, "passed");
  assert.ok(mockEvents.some((e) => e.target === "unprotected"));
  assert.ok(mockEvents.some((e) => e.target === "protected"));
  assert.ok(mockEvents.some((e) => e.ruleType === "NO_REENTRANCY"));
  assert.ok(mockEvents.every((e) => e.txHash === undefined && e.balanceWei === undefined));
  console.log(`ok mock mode streamed ${mockEvents.length} valid RunEvents`);

  const realEvents = await runSampleStream(false);
  assert.ok(!realEvents[0]!.message.includes("MOCK"), `unexpected MOCK label: ${realEvents[0]!.message}`);
  assert.equal(realEvents[realEvents.length - 1]!.status, "passed");
  console.log(`ok real-agents mode omitted MOCK label (${realEvents.length} events)`);

  const prevMockFlag = process.env.DEFENDER_MOCK_AGENTS;
  delete process.env.DEFENDER_MOCK_AGENTS;
  try {
    const loaded = await loadServerAgents();
    assert.equal(loaded.isMock, false, "expected tester/ Grok agents to load on main");
    console.log("ok loadServerAgents resolved real tester/ agents");
  } finally {
    if (prevMockFlag !== undefined) process.env.DEFENDER_MOCK_AGENTS = prevMockFlag;
  }

  // GET /state & GET /balances (200 when configured, 503 when null)
  const stateApp = createApp(mockWriteProperties, mockPickRules, {
    readBalances: async () => ({
      local: true,
      chainId: 43113,
      unprotected: { address: "0x0000000000000000000000000000000000000001", balanceWei: "50000000000000000" },
      protected: { address: "0x0000000000000000000000000000000000000002", balanceWei: "50000000000000000" },
    }),
  });
  for (const path of ["/state", "/balances"]) {
    const res = await stateApp.request(path);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      unprotectedWei: "50000000000000000",
      protectedWei: "50000000000000000",
    });
  }
  const noStateApp = createApp(mockWriteProperties, mockPickRules, {
    readBalances: async () => null,
  });
  assert.equal((await noStateApp.request("/state")).status, 503);
  console.log("ok GET /state and GET /balances return {unprotectedWei, protectedWei} (503 when unconfigured)");

  // AI timeout still runs the live demo and reports timeout honestly
  let demoRanOnTimeout = false;
  const fakeDemo = {
    local: true,
    rpcUrl: "http://127.0.0.1:8547",
    async run(onEvent: (ev: { agent: "defender"; status: "drained" | "blocked"; target: "unprotected" | "protected"; step: "live_attack"; message: string; balanceWei: string; ruleType?: "NO_REENTRANCY" }) => void) {
      demoRanOnTimeout = true;
      onEvent({ agent: "defender", status: "drained", target: "unprotected", step: "live_attack", balanceWei: "0", message: "drained" });
      onEvent({ agent: "defender", status: "blocked", target: "protected", step: "live_attack", balanceWei: "50000000000000000", ruleType: "NO_REENTRANCY", message: "blocked" });
      return { refilled: false, unprotected: "drained" as const, protected: "blocked" as const, ruleType: "NO_REENTRANCY" as const };
    },
    async reset() {
      return { txHash: ("0x" + "1".repeat(64)) as `0x${string}`, balanceWei: "50000000000000000" };
    },
    async readBalances() {
      return {
        local: true,
        chainId: 43113,
        unprotected: { address: "0x0000000000000000000000000000000000000001" as const, balanceWei: "50000000000000000" },
        protected: { address: "0x0000000000000000000000000000000000000002" as const, balanceWei: "50000000000000000" },
      };
    },
  };
  const timeoutApp = createApp(
    () => new Promise(() => {}),
    mockPickRules,
    { demo: fakeDemo, aiTimeoutMs: 50 },
  );
  const startT = await timeoutApp.request("/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(startT.status, 202);
  const { runId: timeoutRunId } = (await startT.json()) as { runId: string };
  const rawTimeoutSse = await (await timeoutApp.request(`/runs/${timeoutRunId}/events`)).text();
  const timeoutEvents: RunEvent[] = [];
  let timeoutEventName = "message";
  for (const line of rawTimeoutSse.split(/\r?\n/)) {
    if (line.startsWith("event:")) {
      timeoutEventName = line.slice(6).trim();
      continue;
    }
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (timeoutEventName === "done") {
      timeoutEventName = "message";
      continue;
    }
    timeoutEvents.push(RunEventSchema.parse(JSON.parse(payload)));
    timeoutEventName = "message";
  }
  assert.equal(demoRanOnTimeout, true);
  assert.ok(timeoutEvents.some((e) => e.message.includes("did not finish within")));
  assert.ok(timeoutEvents.some((e) => e.step === "live_attack" && e.status === "blocked"));
  console.log("ok AI timeout reported honestly and still ran live demo");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
