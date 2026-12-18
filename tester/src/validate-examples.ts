import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FindingSchema,
  ProofResultSchema,
  RuleSchema,
  RunEventSchema,
  TestResultSchema,
} from "@firewall/shared";

const examplesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "shared", "examples");

const schemas = {
  "finding.json": FindingSchema,
  "test-result.json": TestResultSchema,
  "rule.json": RuleSchema,
  "proof-result.json": ProofResultSchema,
  "run-event.json": RunEventSchema,
} as const;

const files = readdirSync(examplesDir).filter((name) => name.endsWith(".json")).sort();

if (files.length === 0) {
  throw new Error("shared/examples has no JSON files");
}

for (const name of files) {
  const schema = schemas[name as keyof typeof schemas];
  if (schema === undefined) {
    throw new Error(`No schema mapped for shared/examples/${name}`);
  }
  const input: unknown = JSON.parse(readFileSync(join(examplesDir, name), "utf8"));
  schema.parse(input);
  console.log(`ok ${name}`);
}
