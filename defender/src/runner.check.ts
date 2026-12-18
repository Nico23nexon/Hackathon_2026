import assert from "node:assert/strict";
import { sampleBankFindings, sampleBankSource } from "./fixtures.js";
import { runTest } from "./runner.js";

const propFinding = sampleBankFindings[0]!;
const normalFinding = sampleBankFindings[1]!;

async function main(): Promise<void> {
  const plainProp = await runTest({
    source: sampleBankSource,
    testSource: propFinding.testSource!,
    findingId: propFinding.id,
    property: propFinding.property,
  });
  assert.equal(plainProp.held, false, `expected plain property to fail, got ${JSON.stringify(plainProp)}`);
  console.log("ok plain property failed:", plainProp.findingId, "runs=", plainProp.runs);

  const protectedProp = await runTest({
    source: sampleBankSource,
    testSource: propFinding.testSource!,
    findingId: propFinding.id,
    property: propFinding.property,
    rules: [{ type: "NO_REENTRANCY" }],
  });
  assert.equal(protectedProp.held, true, `expected protected property to hold: ${protectedProp.detail}`);
  assert.ok(protectedProp.runs > 1, `expected fuzz runs > 1, got ${protectedProp.runs}`);
  console.log("ok protected property held:", protectedProp.findingId, "runs=", protectedProp.runs);

  const protectedNormal = await runTest({
    source: sampleBankSource,
    testSource: normalFinding.testSource!,
    findingId: normalFinding.id,
    property: normalFinding.property,
    rules: [{ type: "NO_REENTRANCY" }],
  });
  assert.equal(protectedNormal.held, true, `expected normal use to hold: ${protectedNormal.detail}`);
  assert.ok(protectedNormal.runs > 1, `expected fuzz runs > 1, got ${protectedNormal.runs}`);
  console.log("ok protected normal held:", protectedNormal.findingId, "runs=", protectedNormal.runs);

  const cappedNormal = await runTest({
    source: sampleBankSource,
    testSource: normalFinding.testSource!,
    findingId: normalFinding.id,
    property: normalFinding.property,
    rules: [{ type: "MAX_OUTFLOW_PER_TX", maxWei: "0" }],
  });
  assert.equal(cappedNormal.held, false, "expected zero maxWei to block normal withdraw");
  console.log("ok restrictive rule broke normal use:", cappedNormal.detail);

  const compileErr = await runTest({
    source: "contract {",
    testSource: normalFinding.testSource!,
    findingId: normalFinding.id,
    property: normalFinding.property,
  });
  assert.equal(compileErr.held, false);
  assert.ok(
    compileErr.detail?.startsWith("COMPILE_ERROR:"),
    `expected COMPILE_ERROR, got ${compileErr.detail}`,
  );
  console.log("ok compile error reported");

  const forbidden = await runTest({
    source: sampleBankSource,
    testSource: "contract Foo { function test_x() public { vm.ffi(new string[](0)); } }",
    findingId: normalFinding.id,
    property: normalFinding.property,
  });
  assert.equal(forbidden.held, false);
  assert.ok(
    forbidden.detail?.startsWith("FORBIDDEN_CHEATCODE:"),
    `expected FORBIDDEN_CHEATCODE, got ${forbidden.detail}`,
  );
  console.log("ok forbidden cheatcode blocked");

  const aliased = await runTest({
    source: sampleBankSource,
    testSource:
      "interface Vm { function ffi(string[] calldata) external returns (bytes memory); }\n" +
      "contract Foo { Vm constant c = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D); }",
    findingId: normalFinding.id,
    property: normalFinding.property,
  });
  assert.equal(aliased.held, false);
  assert.ok(
    aliased.detail?.startsWith("FORBIDDEN_CHEATCODE:"),
    `expected FORBIDDEN_CHEATCODE for Vm alias, got ${aliased.detail}`,
  );
  console.log("ok Vm address alias blocked");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
