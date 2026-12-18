import type { JsonSchema } from "./grok.js";

// JSON Schemas sent to Grok as text.format. Answers are still validated with the shared zod schemas.

const weiAmount = { type: "string", pattern: "^[0-9]{1,78}$" };
const address = { type: "string", pattern: "^0x[0-9a-fA-F]{40}$" };

export const FINDINGS_OUTPUT_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      minItems: 2,
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          id: { type: "string", pattern: "^[a-z][a-z0-9-]{0,47}$" },
          title: { type: "string", minLength: 1, maxLength: 120 },
          property: { type: "string", minLength: 1, maxLength: 400 },
          testSource: { type: "string", minLength: 1 },
        },
        required: ["id", "title", "property", "testSource"],
        additionalProperties: false,
      },
    },
  },
  required: ["findings"],
  additionalProperties: false,
};

function ruleVariant(type: string, extra: Record<string, unknown> = {}): JsonSchema {
  return {
    type: "object",
    properties: { type: { type: "string", const: type }, ...extra },
    required: ["type", ...Object.keys(extra)],
    additionalProperties: false,
  };
}

export const RULES_OUTPUT_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    rules: {
      type: "array",
      maxItems: 10,
      items: {
        anyOf: [
          ruleVariant("NO_REENTRANCY"),
          ruleVariant("MAX_OUTFLOW_PER_TX", { maxWei: weiAmount }),
          ruleVariant("MAX_OUTFLOW_PER_WINDOW", {
            maxWei: weiAmount,
            windowSeconds: { type: "integer", minimum: 1, maximum: 31_536_000 },
          }),
          ruleVariant("CALLER_OUTFLOW_LIMIT"),
          ruleVariant("RESTRICTED_FUNCTION", {
            signature: { type: "string", pattern: "^[A-Za-z_][A-Za-z0-9_]*\\([A-Za-z0-9_,\\[\\]]*\\)$" },
            allowed: { type: "array", minItems: 1, items: address },
          }),
        ],
      },
    },
  },
  required: ["rules"],
  additionalProperties: false,
};
