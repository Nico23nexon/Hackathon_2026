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
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
