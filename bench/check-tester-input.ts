import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTesterSource } from "./tester-input.js";

// Confirms tester input is contract source only. No API call.

const here = dirname(fileURLToPath(import.meta.url));
const casesDir = join(here, "cases");
const runner = readFileSync(join(here, "run-pipeline.ts"), "utf8");
const folders = readdirSync(casesDir)
  .filter((name) => /^\d{3}-/.test(name))
  .sort();

let failures = 0;

if (!runner.includes("const source = loadTesterSource(join(casesDir, folder));")) {
  console.log("FAIL run-pipeline.ts does not load tester source through loadTesterSource");
  failures++;
}
if (!runner.includes("await prove(source, writeCounted, pickCounted, { onEvent })")) {
  console.log("FAIL run-pipeline.ts does not pass only source into prove");
  failures++;
}
if (runner.includes("prove(meta") || runner.includes("prove(JSON")) {
  console.log("FAIL run-pipeline.ts passes case metadata into prove");
  failures++;
}

for (const folder of folders) {
  const source = loadTesterSource(join(casesDir, folder));
  const leaks = [];
  if (source.includes('"hasBug"')) leaks.push("hasBug");
  if (source.includes('"category"')) leaks.push("category");
  if (source.includes("case.json")) leaks.push("case.json");
  if (/\bcontract\s+\w+PropertyTest\b/.test(source)) leaks.push("reference test");
  if (source.trim() === "") leaks.push("empty");
  if (leaks.length > 0) {
    console.log(`FAIL ${folder}: tester source contains ${leaks.join(", ")}`);
    failures++;
  } else {
    console.log(`ok   ${folder}: tester source is contract only (${source.length} chars)`);
  }
}

if (folders.length !== 63) {
  console.log(`FAIL expected 63 cases, found ${folders.length}`);
  failures++;
}

if (failures > 0) {
  console.log(`check-tester-input: ${failures} failure(s)`);
  process.exit(1);
}
console.log("check-tester-input: ok");
