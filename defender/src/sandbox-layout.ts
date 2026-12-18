// Sandbox layout agreed with tester/ (owner A).
export const TARGET_PATH = "src/Target.sol";
export const HARNESS_PATH = "test/Harness.sol";
export const TARGET_IMPORT = "../src/Target.sol";
export const HARNESS_IMPORT = "./Harness.sol";

export const FINDING_ID_PATTERN = /^[a-z][a-z0-9-]{0,47}$/;

export function testPath(findingId: string): string {
  return `test/${findingId}.t.sol`;
}

/** "reentrancy-solvency" -> "ReentrancySolvencyPropertyTest" */
export function testContractName(findingId: string): string {
  const pascal = findingId
    .split("-")
    .filter((part) => part.length > 0)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("");
  return `${pascal}PropertyTest`;
}
