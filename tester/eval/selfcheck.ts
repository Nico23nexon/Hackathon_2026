import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Finding } from "@firewall/shared";
import { declaredContracts, testSourceProblems } from "../src/agents.js";
import { forgeBuild, forgeTest, prepareSandbox, removeSandbox } from "./forge-sandbox.js";

// Offline check of the eval pipeline, no Grok call. The test below is a hand-written FIXTURE,
// not agent output: it proves that the agreed testSource interface passes the validator,
// compiles against the plain Harness, and that Foundry passes/fails it as expected.

const here = dirname(fileURLToPath(import.meta.url));

const FIXTURE_TEST = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {__NAME__} from "../src/Target.sol";

contract DepositBoundPropertyTest is Harness {
    __NAME__ internal target;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        target = __NAME__(payable(deployTarget(type(__NAME__).creationCode, "")));
    }

    function testFuzz_userNeverReceivesMoreThanDeposited(uint256 a, uint256 b) public {
        a = bound(a, 1 wei, 1000 ether);
        b = bound(b, a, 2000 ether);
        vm.deal(alice, a);
        vm.deal(bob, b);
        vm.prank(bob);
        target.deposit{value: b}();
        vm.prank(alice);
        target.deposit{value: a}();
        uint256 credit = target.balances(alice);
        vm.prank(alice);
        try target.withdraw(credit) {} catch {}
        assertLe(alice.balance, a);
    }
}
`;

const CASES = [
  { file: "C1SimpleBank.sol", expectHolds: true },
  { file: "W4DoubleCredit.sol", expectHolds: false },
];

let failures = 0;
for (const c of CASES) {
  const source = readFileSync(join(here, "contracts", c.file), "utf8");
  const names = declaredContracts(source);
  const name = names[0] ?? "";
  const finding: Finding & { testSource: string } = {
    id: "deposit-bound",
    title: "FIXTURE deposit bound",
    property: "a user never receives more than they deposited",
    testSource: FIXTURE_TEST.replaceAll("__NAME__", name),
  };

  const problems = testSourceProblems(finding, names);
  if (problems.length > 0) {
    console.log(`FAIL ${c.file}: validator rejected fixture: ${problems.join("; ")}`);
    failures++;
    continue;
  }

  const dir = prepareSandbox(source, [finding]);
  try {
    const build = await forgeBuild(dir);
    if (build.code !== 0) {
      console.log(`FAIL ${c.file}: forge build failed\n${build.stdout}${build.stderr}`);
      failures++;
      continue;
    }
    const { outcomes } = await forgeTest(dir, [finding]);
    const holds = outcomes.length > 0 && outcomes.every((o) => o.passed);
    const ok = outcomes.length > 0 && holds === c.expectHolds;
    console.log(`${ok ? "ok  " : "FAIL"} ${c.file}: property ${holds ? "held" : "violated"} (expected ${c.expectHolds ? "held" : "violated"}, ${outcomes.length} test)`);
    if (!ok) failures++;
  } finally {
    removeSandbox(dir);
  }
}

if (failures > 0) {
  console.log(`selfcheck: ${failures} failure(s)`);
  process.exit(1);
}
console.log("selfcheck: ok");
