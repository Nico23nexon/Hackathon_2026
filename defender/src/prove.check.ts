import assert from "node:assert/strict";
import { ProofResultSchema, type Rule } from "@firewall/shared";
import { sampleBankFindings, sampleBankSource } from "./fixtures.js";
import { prove, type ProofEvent } from "./prove.js";

async function main(): Promise<void> {
  // (a) Right rule on first attempt -> passed in 1 attempt
  const eventsA: ProofEvent[] = [];
  const resA = await prove(
    sampleBankSource,
    async () => sampleBankFindings,
    async () => [{ type: "NO_REENTRANCY" }],
    { onEvent: (e) => eventsA.push(e) },
  );
  ProofResultSchema.parse(resA);
  assert.equal(resA.passed, true);
  assert.equal(resA.attempts, 1);
  assert.equal(resA.propertiesHold, true);
  assert.equal(resA.normalUseWorks, true);
  assert.ok(eventsA.some((e) => e.target === "unprotected" && e.status === "failed"));
  assert.ok(eventsA.some((e) => e.target === "protected" && e.status === "passed"));
  console.log("ok prove case (a): passed on attempt 1");

  // (b) Empty rules first, then NO_REENTRANCY after feedback -> passed in 2 attempts
  let seenFeedbackB: string | undefined;
  let callsB = 0;
  const resB = await prove(
    sampleBankSource,
    async () => sampleBankFindings,
    async (_src, _findings, feedback) => {
      callsB += 1;
      if (callsB === 1) return [];
      seenFeedbackB = feedback;
      return [{ type: "NO_REENTRANCY" }];
    },
  );
  ProofResultSchema.parse(resB);
  assert.equal(resB.passed, true);
  assert.equal(resB.attempts, 2);
  assert.ok(seenFeedbackB?.includes("reentrancy-solvency"), `expected feedback to mention property: ${seenFeedbackB}`);
  console.log("ok prove case (b): recovered after empty rules on attempt 2");

  // (c) Always empty rules -> fails after 4 attempts
  const resC = await prove(
    sampleBankSource,
    async () => sampleBankFindings,
    async () => [],
  );
  ProofResultSchema.parse(resC);
  assert.equal(resC.passed, false);
  assert.equal(resC.attempts, 4);
  assert.equal(resC.propertiesHold, false);
  assert.equal(resC.normalUseWorks, true);
  console.log("ok prove case (c): stopped at max 4 attempts");

  // (d) Restrictive rule breaks normal use on attempt 1, fixed on attempt 2
  let seenFeedbackD: string | undefined;
  let callsD = 0;
  const resD = await prove(
    sampleBankSource,
    async () => sampleBankFindings,
    async (_src, _findings, feedback): Promise<Rule[]> => {
      callsD += 1;
      if (callsD === 1) {
        return [{ type: "NO_REENTRANCY" }, { type: "MAX_OUTFLOW_PER_TX", maxWei: "1" }];
      }
      seenFeedbackD = feedback;
      return [{ type: "NO_REENTRANCY" }];
    },
  );
  ProofResultSchema.parse(resD);
  assert.equal(resD.passed, true);
  assert.equal(resD.attempts, 2);
  assert.ok(
    seenFeedbackD?.includes("normal-deposit-withdraw"),
    `expected feedback to mention normal-deposit-withdraw: ${seenFeedbackD}`,
  );
  console.log("ok prove case (d): recovered after breaking normal use on attempt 2");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
