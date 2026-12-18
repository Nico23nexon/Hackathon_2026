import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FindingSchema, type Finding } from "@firewall/shared";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FIXTURES_DIR = fileURLToPath(new URL("../fixtures/", import.meta.url));

export const sampleBankSource = readFileSync(
  join(REPO_ROOT, "contracts", "src", "SampleBank.sol"),
  "utf8",
);

export const sampleBankFindings: Finding[] = [
  FindingSchema.parse({
    id: "reentrancy-solvency",
    title: "No reentrancy drain",
    property: "A caller never receives more than they deposited, even across reentrant withdrawals",
    testSource: readFileSync(join(FIXTURES_DIR, "reentrancy-solvency.t.sol"), "utf8"),
  }),
  FindingSchema.parse({
    id: "normal-deposit-withdraw",
    title: "Normal deposit and withdraw",
    property: "An honest user can deposit and withdraw their own funds",
    testSource: readFileSync(join(FIXTURES_DIR, "normal-deposit-withdraw.t.sol"), "utf8"),
  }),
];
