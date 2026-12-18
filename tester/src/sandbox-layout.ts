// Interface agreed with owner D (defender). D's Foundry sandbox lays files out like this:
//   src/Target.sol        the submitted contract source, verbatim
//   test/Harness.sol      abstract contract Harness is Test, with
//                         deployTarget(bytes creationCode, bytes initData) internal returns (address)
//                         deployReentrantCaller(address target, bytes secondCall) internal returns (ReentrantCaller)
//                         and contract ReentrantCaller { execute(bytes setupCall) external payable; ... }
//                         D ships a plain variant (fuzzing) and a protected variant (FirewallProxy + rules)
//   test/<findingId>.t.sol  one Finding.testSource per file
// A test passing means the property holds; a failing test means Foundry found a violation.
// Finding ids that start with "normal-" are normal-use checks (honest deposit/withdraw), not safety properties.

export const TARGET_PATH = "src/Target.sol";
export const HARNESS_PATH = "test/Harness.sol";
export const TARGET_IMPORT = "../src/Target.sol";
export const HARNESS_IMPORT = "./Harness.sol";

export const FINDING_ID_PATTERN = /^[a-z][a-z0-9-]{0,47}$/;

export function testPath(findingId: string): string {
  return `test/${findingId}.t.sol`;
}

/** "deposit-bound" -> "DepositBoundPropertyTest" */
export function testContractName(findingId: string): string {
  const pascal = findingId
    .split("-")
    .filter((part) => part.length > 0)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("");
  return `${pascal}PropertyTest`;
}

export function isNormalFindingId(id: string): boolean {
  return id.startsWith("normal-");
}
