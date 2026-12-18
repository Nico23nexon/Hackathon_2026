import assert from "node:assert/strict";
import { RunEventSchema, type RunEvent } from "@firewall/shared";
import { mockPickRules, mockWriteProperties } from "./agents.js";
import { createApp } from "./app.js";

async function main(): Promise<void> {
  const app = createApp(mockWriteProperties, mockPickRules);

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

  const startRes = await app.request("/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(startRes.status, 202);
  const { runId } = (await startRes.json()) as { runId: string };
  assert.ok(typeof runId === "string" && runId.length > 0);
  console.log("ok POST /runs {} -> 202", runId);

  const sseRes = await app.request(`/runs/${runId}/events`);
  assert.equal(sseRes.status, 200);
  const rawSse = await sseRes.text();

  const events: RunEvent[] = rawSse
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => RunEventSchema.parse(JSON.parse(line.slice(5).trim())));

  assert.ok(events.length >= 4, `expected at least 4 events, got ${events.length}`);
  assert.equal(events[events.length - 1]!.status, "passed");
  assert.ok(events.some((e) => e.target === "unprotected"));
  assert.ok(events.some((e) => e.target === "protected"));
  assert.ok(events.some((e) => e.ruleType === "NO_REENTRANCY"));
  assert.ok(events.every((e) => e.txHash === undefined && e.balanceWei === undefined));
  console.log(`ok GET /runs/${runId}/events streamed ${events.length} valid RunEvents`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
