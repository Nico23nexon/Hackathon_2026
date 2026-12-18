const GROK_BASE_URL = "https://api.grok.com/v1";
const REQUEST_TIMEOUT_MS = 90_000;
/** grok-4.7 defaults to "high", which makes each call take minutes. */
const REASONING_EFFORT = "low";

export type JsonSchema = Record<string, unknown>;

export interface StructuredRequest {
  /** Name of the json_schema format, [a-zA-Z0-9_-]. */
  name: string;
  schema: JsonSchema;
  system: string;
  user: string;
}

export class GrokError extends Error {
  override name = "GrokError";
}

function requireEnv(name: "XAI_API_KEY" | "XAI_MODEL"): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new GrokError(`${name} is not set`);
  }
  return value.trim();
}

interface ResponsesContent {
  type?: string;
  text?: string;
  refusal?: string;
}

interface ResponsesOutputItem {
  type?: string;
  content?: ResponsesContent[];
}

interface ResponsesBody {
  status?: string;
  error?: { message?: string } | null;
  output?: ResponsesOutputItem[];
}

function extractText(body: ResponsesBody): string {
  if (body.error) {
    throw new GrokError(`Grok error: ${body.error.message ?? "unknown"}`);
  }
  if (body.status !== undefined && body.status !== "completed") {
    throw new GrokError(`Grok response status: ${body.status}`);
  }
  let text: string | undefined;
  for (const item of body.output ?? []) {
    if (item.type !== undefined && item.type !== "message") continue;
    for (const part of item.content ?? []) {
      if (part.type === "refusal") {
        throw new GrokError(`Grok refused: ${part.refusal ?? ""}`);
      }
      if (part.type === "output_text" && typeof part.text === "string") {
        text = part.text;
      }
    }
  }
  if (text === undefined) throw new GrokError("Grok response has no output_text");
  return text;
}

/**
 * Calls POST /v1/responses with a strict json_schema format and returns the parsed JSON.
 * The caller must still validate the result with zod.
 */
export async function callGrokStructured(req: StructuredRequest): Promise<unknown> {
  const apiKey = requireEnv("XAI_API_KEY");
  const model = requireEnv("XAI_MODEL");

  const res = await fetch(`${GROK_BASE_URL}/responses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      reasoning: { effort: REASONING_EFFORT },
      input: [
        { role: "system", content: req.system },
        { role: "user", content: req.user },
      ],
      text: {
        format: { type: "json_schema", name: req.name, schema: req.schema, strict: true },
      },
      store: false,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const raw = await res.text();
  if (!res.ok) {
    throw new GrokError(`Grok HTTP ${res.status}: ${sanitizeUpstream(raw)}`);
  }

  let body: ResponsesBody;
  try {
    body = JSON.parse(raw) as ResponsesBody;
  } catch {
    throw new GrokError(`Grok HTTP 200 body is not JSON: ${sanitizeUpstream(raw)}`);
  }
  const text = extractText(body);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new GrokError(`Grok output is not JSON: ${sanitizeUpstream(text)}`);
  }
}

/** Keep GrokError messages short and free of secrets/paths from upstream bodies. */
function sanitizeUpstream(raw: string): string {
  return raw.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]").replace(/\s+/g, " ").trim().slice(0, 200);
}
