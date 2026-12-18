import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Finding } from "@firewall/shared";
import { declaredContracts, testSourceProblems } from "../tester/src/agents.js";
import { FINDING_ID_PATTERN } from "../tester/src/sandbox-layout.js";
import {
  forgeBuild,
  prepareSandbox,
  removeSandbox,
  runForge,
} from "../tester/eval/forge-sandbox.js";

// Offline label check for bench cases. Imports the tester eval Foundry sandbox;
// does not copy that runner, call the xAI API, or touch any chain.

interface CaseMeta {
  id: string;
  name: string;
  category: string;
  hasBug: boolean;
  description: string;
}

const here = dirname(fileURLToPath(import.meta.url));
const casesDir = join(here, "cases");

function loadCase(folder: string): {
  folder: string;
  meta: CaseMeta;
  source: string;
  finding: Finding & { testSource: string };
} {
  const dir = join(casesDir, folder);
  const files = readdirSync(dir);
  const solFiles = files.filter((f) => f.endsWith(".sol") && !f.endsWith(".t.sol"));
  const testFiles = files.filter((f) => f.endsWith(".t.sol"));
  if (solFiles.length !== 1) throw new Error(`${folder}: expected one contract .sol, found ${solFiles.length}`);
  if (testFiles.length !== 1) throw new Error(`${folder}: expected one reference .t.sol, found ${testFiles.length}`);

  const meta = JSON.parse(readFileSync(join(dir, "case.json"), "utf8")) as CaseMeta;
  const source = readFileSync(join(dir, solFiles[0]!), "utf8");
  const testSource = readFileSync(join(dir, testFiles[0]!), "utf8");
  const findingId = testFiles[0]!.replace(/\.t\.sol$/, "");
  if (!FINDING_ID_PATTERN.test(findingId)) {
    throw new Error(`${folder}: test file id "${findingId}" is not kebab-case`);
  }

  return {
    folder,
    meta,
    source,
    finding: {
      id: findingId,
      title: `reference ${findingId}`,
      property: meta.description,
      testSource,
    },
  };
}

function printRun(label: string, stdout: string, stderr: string): void {
  console.log(`----- ${label} stdout -----`);
  process.stdout.write(stdout.endsWith("\n") || stdout === "" ? stdout : `${stdout}\n`);
  if (stderr !== "") {
    console.log(`----- ${label} stderr -----`);
    process.stdout.write(stderr.endsWith("\n") ? stderr : `${stderr}\n`);
  }
}

const folders = readdirSync(casesDir)
  .filter((name) => /^\d{3}-/.test(name))
  .sort();

if (folders.length !== 3) {
  console.error(`expected exactly 3 cases, found ${folders.length}`);
  process.exit(1);
}

let failures = 0;

for (const folder of folders) {
  const c = loadCase(folder);
  const names = declaredContracts(c.source);
  console.log(`\n======== ${c.folder} hasBug=${c.meta.hasBug} category=${c.meta.category} ========`);

  const problems = testSourceProblems(c.finding, names, c.source);
  if (problems.length > 0) {
    console.log(`FAIL ${c.folder}: reference test rejected by tester format: ${problems.join("; ")}`);
    failures++;
    continue;
  }

  const dir = prepareSandbox(c.source, [c.finding]);
  try {
    const build = await forgeBuild(dir);
    printRun(`${c.folder} forge build`, build.stdout, build.stderr);
    console.log(`forge build exit=${build.code} timedOut=${build.timedOut}`);
    if (build.code !== 0 || build.timedOut) {
      console.log(`FAIL ${c.folder}: compile failed`);
      failures++;
      continue;
    }

    const test = await runForge(dir, ["test", "-vv"]);
    printRun(`${c.folder} forge test`, test.stdout, test.stderr);
    console.log(`forge test exit=${test.code} timedOut=${test.timedOut}`);
    if (test.timedOut) {
      console.log(`FAIL ${c.folder}: forge test timed out`);
      failures++;
      continue;
    }

    const passed = test.code === 0;
    const labelHolds = c.meta.hasBug ? !passed : passed;
    if (!labelHolds) {
      console.log(
        `FAIL ${c.folder}: reference test ${passed ? "passed" : "failed"} but hasBug=${c.meta.hasBug}`,
      );
      failures++;
    } else {
      console.log(
        `ok   ${c.folder}: reference test ${passed ? "passed" : "failed"} (hasBug=${c.meta.hasBug})`,
      );
    }
  } finally {
    removeSandbox(dir);
  }
}

if (failures > 0) {
  console.log(`\ncheck-cases: ${failures} failure(s)`);
  process.exit(1);
}
console.log("\ncheck-cases: ok");
