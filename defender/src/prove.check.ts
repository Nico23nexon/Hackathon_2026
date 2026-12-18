import assert from "node:assert/strict";
import { ProofResultSchema, type Finding, type Rule } from "@firewall/shared";
import { sampleBankFindings, sampleBankSource } from "./fixtures.js";
import { prove, type ProofEvent } from "./prove.js";

const SAFE_BANK_SOURCE = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract SafeBank {
    mapping(address => uint256) public balances;

    function deposit() external payable {
        balances[msg.sender] += msg.value;
    }

    function withdraw() external {
        uint256 amount = balances[msg.sender];
        require(amount > 0, "zero");
        balances[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
    }
}
`;

const SAFE_PROP_TEST = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness, ReentrantCaller} from "./Harness.sol";
import {SafeBank} from "../src/Target.sol";

contract SafeReentrancyPropertyTest is Harness {
    SafeBank private bank;

    function setUp() public {
        bank = SafeBank(payable(deployTarget(type(SafeBank).creationCode, "")));
        address honest = makeAddr("honest");
        vm.deal(honest, 5 ether);
        vm.prank(honest);
        bank.deposit{value: 5 ether}();
    }

    function testFuzz_safeAgainstReentrantWithdraw(uint256 dep) public {
        dep = bound(dep, 0.1 ether, 2 ether);
        ReentrantCaller caller = deployReentrantCaller(
            address(bank),
            abi.encodeCall(SafeBank.withdraw, ())
        );
        vm.deal(address(this), dep);
        caller.execute{value: dep}(abi.encodeCall(SafeBank.deposit, ()));
        assertLe(address(caller).balance, dep);
    }
}
`;

const SAFE_NORMAL_TEST = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {SafeBank} from "../src/Target.sol";

contract NormalSafeBankTest is Harness {
    SafeBank private bank;

    function setUp() public {
        bank = SafeBank(payable(deployTarget(type(SafeBank).creationCode, "")));
    }

    function test_normalWithdrawWorks() public {
        address bob = makeAddr("bob");
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        bank.deposit{value: 1 ether}();
        vm.prank(bob);
        bank.withdraw();
        assertEq(bob.balance, 1 ether);
    }
}
`;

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
  const stepsA = eventsA.map((e) => e.step).filter((s): s is NonNullable<typeof s> => s !== undefined);
  for (const required of ["read_contract", "write_test", "find_bug", "pick_rule", "prove"] as const) {
    assert.ok(stepsA.includes(required), `expected step ${required} in ${JSON.stringify(stepsA)}`);
  }
  assert.ok(
    eventsA.some(
      (e) =>
        e.step === "find_bug" &&
        e.target === "unprotected" &&
        e.status === "failed" &&
        e.message.includes(sampleBankFindings[0]!.property),
    ),
    "expected find_bug event with plain-English property sentence",
  );
  assert.ok(eventsA.some((e) => e.step === "prove" && e.target === "protected" && e.status === "passed"));
  console.log("ok prove case (a): passed on attempt 1 with all steps and property sentence");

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

  // (e) Safe contract holds without rules -> "No violation found", pickRules never called
  let pickCallsE = 0;
  const eventsE: ProofEvent[] = [];
  const resE = await prove(
    SAFE_BANK_SOURCE,
    async (): Promise<Finding[]> => [
      { id: "safe-reentrancy", title: "Safe", property: "No reentrant drain", testSource: SAFE_PROP_TEST },
      { id: "normal-safe", title: "Normal", property: "Normal withdraw", testSource: SAFE_NORMAL_TEST },
    ],
    async () => {
      pickCallsE += 1;
      return [];
    },
    { onEvent: (e) => eventsE.push(e) },
  );
  ProofResultSchema.parse(resE);
  assert.equal(resE.passed, false);
  assert.equal(resE.attempts, 0);
  assert.equal(resE.propertiesHold, true);
  assert.equal(resE.detail, "No violation found");
  assert.equal(pickCallsE, 0);
  assert.ok(eventsE.some((e) => e.message === "No violation found"));
  console.log("ok prove case (e): safe contract ended with No violation found");

  // (f) Test rewrite triggers re-run of unprotected baseline
  let writeCallsF = 0;
  const eventsF: ProofEvent[] = [];
  const resF = await prove(
    sampleBankSource,
    async () => {
      writeCallsF += 1;
      if (writeCallsF === 1) {
        return [
          { ...sampleBankFindings[0]!, testSource: "broken solidity {" },
          sampleBankFindings[1]!,
        ];
      }
      return sampleBankFindings;
    },
    async () => [{ type: "NO_REENTRANCY" }],
    { onEvent: (e) => eventsF.push(e) },
  );
  ProofResultSchema.parse(resF);
  assert.equal(resF.passed, true);
  // attempts counts protected proof rounds only (test rewrites before rules do not inflate it).
  assert.equal(resF.attempts, 1);
  const unprotectedPropEvents = eventsF.filter(
    (e) => e.target === "unprotected" && e.message.includes("reentrancy-solvency"),
  );
  assert.equal(unprotectedPropEvents.length, 2, "expected baseline to re-run after test rewrite");
  console.log("ok prove case (f): baseline re-ran after test rewrite");

  // (g) Missing normal- check -> rejected, never passed
  let pickCallsG = 0;
  const resG = await prove(
    sampleBankSource,
    async () => [sampleBankFindings[0]!],
    async () => {
      pickCallsG += 1;
      return [{ type: "NO_REENTRANCY" }];
    },
  );
  ProofResultSchema.parse(resG);
  assert.equal(resG.passed, false);
  assert.equal(resG.normalUseWorks, false);
  assert.equal(pickCallsG, 0);
  assert.ok(resG.detail?.includes("normal-"), `expected missing normal- detail, got ${resG.detail}`);
  console.log("ok prove case (g): missing normal- check rejected");

  // (h) COMPILE_ERROR / FORBIDDEN_CHEATCODE is not a real baseline failure
  let pickCallsH = 0;
  const resH = await prove(
    sampleBankSource,
    async () => [
      { ...sampleBankFindings[0]!, testSource: "contract X { function test_x() public { vm.ffi(new string[](0)); } }" },
      sampleBankFindings[1]!,
    ],
    async () => {
      pickCallsH += 1;
      return [{ type: "NO_REENTRANCY" }];
    },
  );
  ProofResultSchema.parse(resH);
  assert.equal(resH.passed, false);
  assert.equal(pickCallsH, 0);
  console.log("ok prove case (h): forbidden/compile error never counted as real failure");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
