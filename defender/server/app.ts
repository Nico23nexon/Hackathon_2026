import { randomUUID } from "node:crypto";
import { MAX_SOURCE_CHARS, RunEventSchema, type ProofResult, type RunEvent } from "@firewall/shared";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { sampleBankFindings, sampleBankSource } from "../src/fixtures.js";
import { prove, type PickRules, type ProofEvent, type WriteProperties } from "../src/prove.js";
import { readDemoBalances, type DemoBalances, type DemoController } from "./demo.js";

const SAMPLE_BANK_NORMAL_FINDINGS = sampleBankFindings.filter((f) => f.id.startsWith("normal-"));
const DEFAULT_AI_TIMEOUT_MS = 120_000;
const DEFAULT_CORS_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173", "http://drainproof.test:5173"];
const RUN_TTL_MS = 30 * 60_000;
const MAX_RUNS = 50;
const MAX_CUSTOM_CONCURRENT = 2;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_RESET = 6;
const RATE_LIMIT_RUNS = 10;

export interface CreateAppOptions {
  isMockAgents?: boolean;
  demo?: DemoController | null;
  readBalances?: () => Promise<DemoBalances | null>;
  aiTimeoutMs?: number;
  /** Shared secret required in Authorization: Bearer … or x-defender-token. Empty = local-only trust. */
  accessToken?: string;
  corsOrigins?: string[];
}

function parseCreateRunBody(raw: unknown): { source?: string } | string {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return "Request body must be a JSON object";
  }
  const source = (raw as Record<string, unknown>).source;
  if (source === undefined) return {};
  if (typeof source !== "string" || source.length < 1 || source.length > MAX_SOURCE_CHARS) {
    return `source must be a non-empty string up to ${MAX_SOURCE_CHARS} chars`;
  }
  return { source };
}

interface RunState {
  events: RunEvent[];
  done: boolean;
  wake: Set<() => void>;
  createdAt: number;
}

function notifyAll(run: RunState): void {
  for (const fn of run.wake) fn();
  run.wake.clear();
}

/** Log full detail server-side; return a short client-safe message. */
function clientError(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : String(err);
  console.error("[defender]", message);
  if (/ENOENT|EACCES|ECONNREFUSED|private key|rpc|api\./i.test(message) || message.length > 180) {
    return fallback;
  }
  return message.slice(0, 180);
}

function authorized(c: { req: { header: (name: string) => string | undefined } }, token: string): boolean {
  if (token === "") return true;
  const header = c.req.header("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const alt = c.req.header("x-defender-token")?.trim() ?? "";
  return bearer === token || alt === token;
}

type TimedProofOutcome =
  | { kind: "result"; result: ProofResult }
  | { kind: "timeout" }
  | { kind: "error"; message: string };

async function runProofWithTimeout(
  runProof: (signal: AbortSignal) => Promise<ProofResult>,
  timeoutMs: number,
): Promise<TimedProofOutcome> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<TimedProofOutcome>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ kind: "timeout" });
    }, timeoutMs);
  });
  const proofPromise: Promise<TimedProofOutcome> = runProof(controller.signal)
    .then((result): TimedProofOutcome => ({ kind: "result", result }))
    .catch((err: unknown): TimedProofOutcome => ({
      kind: "error",
      message: clientError(err, "AI proof failed"),
    }));
  try {
    return await Promise.race([proofPromise, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (!controller.signal.aborted) controller.abort();
  }
}

export function createApp(
  writeProperties: WriteProperties,
  pickRules: PickRules,
  options?: CreateAppOptions,
): Hono {
  const app = new Hono();
  const corsOrigins = options?.corsOrigins ?? DEFAULT_CORS_ORIGINS;
  const accessToken = options?.accessToken ?? process.env.DEFENDER_TOKEN?.trim() ?? "";
  const aiTimeoutMs = options?.aiTimeoutMs ?? Number(process.env.AI_TIMEOUT_MS ?? DEFAULT_AI_TIMEOUT_MS);

  app.use(
    "*",
    cors({
      origin: corsOrigins,
      allowMethods: ["GET", "POST", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization", "x-defender-token", "Accept"],
    }),
  );

  const runs = new Map<string, RunState>();
  const isMock = options?.isMockAgents ?? false;
  const demo = options?.demo ?? null;
  const loadBalances =
    options?.readBalances ?? (() => (demo !== null ? demo.readBalances() : readDemoBalances()));
  let demoBusy = false;
  let customInFlight = 0;
  const rateBuckets = new Map<string, { reset: number; runs: number; windowStart: number }>();

  function evictRuns(): void {
    const now = Date.now();
    for (const [id, run] of runs) {
      if (run.done && now - run.createdAt > RUN_TTL_MS) runs.delete(id);
    }
    while (runs.size > MAX_RUNS) {
      let oldestId: string | undefined;
      let oldestAt = Infinity;
      for (const [id, run] of runs) {
        if (run.done && run.createdAt < oldestAt) {
          oldestAt = run.createdAt;
          oldestId = id;
        }
      }
      if (oldestId === undefined) break;
      runs.delete(oldestId);
    }
  }

  function rateLimit(key: string, kind: "reset" | "runs"): string | null {
    const now = Date.now();
    let bucket = rateBuckets.get(key);
    if (bucket === undefined || now - bucket.windowStart > RATE_WINDOW_MS) {
      bucket = { reset: 0, runs: 0, windowStart: now };
      rateBuckets.set(key, bucket);
    }
    if (kind === "reset") {
      bucket.reset += 1;
      if (bucket.reset > RATE_LIMIT_RESET) return "Too many reset requests; try again later";
    } else {
      bucket.runs += 1;
      if (bucket.runs > RATE_LIMIT_RUNS) return "Too many run requests; try again later";
    }
    return null;
  }

  function pushEvent(runId: string, run: RunState, event: ProofEvent): void {
    const validated = RunEventSchema.parse({
      runId,
      time: new Date().toISOString(),
      ...event,
    });
    run.events.push(validated);
    notifyAll(run);
  }

  function requireAuth(c: Parameters<typeof authorized>[0]) {
    if (!authorized(c, accessToken)) {
      return { error: "Unauthorized", status: 401 as const };
    }
    return null;
  }

  const handleState = async (c: Context) => {
    try {
      const balances = await loadBalances();
      if (balances === null) {
        return c.json({ error: "Demo deployments not configured" }, 503);
      }
      return c.json(
        {
          unprotectedWei: balances.unprotected.balanceWei,
          protectedWei: balances.protected.balanceWei,
        },
        200,
      );
    } catch (err: unknown) {
      return c.json({ error: clientError(err, "Failed to read demo balances") }, 503);
    }
  };

  app.get("/state", handleState);
  app.get("/balances", handleState);

  app.post("/runs", async (c) => {
    const authErr = requireAuth(c);
    if (authErr) return c.json({ error: authErr.error }, authErr.status);

    const clientKey = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const limited = rateLimit(clientKey, "runs");
    if (limited !== null) return c.json({ error: limited }, 429);

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const parsed = parseCreateRunBody(rawBody);
    if (typeof parsed === "string") {
      return c.json({ error: parsed }, 400);
    }

    const usingDefault = parsed.source === undefined;
    const willRunDemo = usingDefault && demo !== null;
    if (willRunDemo && demoBusy) {
      return c.json({ error: "A demo run is already in progress" }, 409);
    }
    if (!usingDefault && customInFlight >= MAX_CUSTOM_CONCURRENT) {
      return c.json({ error: "Too many concurrent custom runs" }, 429);
    }
    if (willRunDemo) {
      demoBusy = true;
    }
    if (!usingDefault) {
      customInFlight += 1;
    }

    evictRuns();
    const runId = randomUUID();
    const run: RunState = { events: [], done: false, wake: new Set(), createdAt: Date.now() };
    runs.set(runId, run);

    const source = parsed.source ?? sampleBankSource;
    const startPrefix = isMock ? "MOCK agents: proof run started" : "Proof run started";
    pushEvent(runId, run, {
      agent: "system",
      status: "running",
      step: "read_contract",
      message: usingDefault ? `${startPrefix} using SampleBank` : startPrefix,
    });

    const normalFindings = usingDefault ? SAMPLE_BANK_NORMAL_FINDINGS : undefined;
    const timeoutMs = Number.isFinite(aiTimeoutMs) && aiTimeoutMs > 0 ? aiTimeoutMs : DEFAULT_AI_TIMEOUT_MS;

    void (async () => {
      if (willRunDemo && demo !== null) {
        let aiActive = true;
        const outcome = await runProofWithTimeout(
          (signal) =>
            prove(source, writeProperties, pickRules, {
              ...(normalFindings !== undefined ? { normalFindings } : {}),
              onEvent: (ev) => {
                if (aiActive && !run.done) pushEvent(runId, run, ev);
              },
              signal,
            }),
          timeoutMs,
        );
        aiActive = false;

        const targetLabel = demo.local ? "local Anvil" : "Fuji";
        if (outcome.kind === "timeout") {
          pushEvent(runId, run, {
            agent: "system",
            status: "failed",
            step: "live_attack",
            message: `AI proof did not finish within ${Math.round(timeoutMs / 1000)}s — continuing to ${targetLabel} live demo`,
          });
        } else if (outcome.kind === "error") {
          pushEvent(runId, run, {
            agent: "system",
            status: "failed",
            step: "live_attack",
            message: `AI proof failed (${outcome.message}) — continuing to ${targetLabel} live demo`,
          });
        } else if (outcome.result.detail === "No violation found") {
          pushEvent(runId, run, {
            agent: "system",
            status: "running",
            step: "live_attack",
            message: `AI found no violation — continuing to ${targetLabel} live demo`,
          });
        } else if (!outcome.result.passed) {
          pushEvent(runId, run, {
            agent: "system",
            status: "failed",
            step: "live_attack",
            message: `AI proof did not pass after ${outcome.result.attempts} attempt(s) — continuing to ${targetLabel} live demo`,
          });
        } else {
          pushEvent(runId, run, {
            agent: "system",
            status: "running",
            step: "live_attack",
            message: `Proof passed — starting ${targetLabel} live demo`,
          });
        }

        const demoResult = await demo.run((ev) => pushEvent(runId, run, ev));
        const ok = demoResult.unprotected === "drained" && demoResult.protected === "blocked";
        pushEvent(runId, run, {
          agent: "system",
          status: ok ? "passed" : "failed",
          step: "live_attack",
          message: ok ? "Live demo completed" : "Live demo finished with unexpected bank outcome",
        });
        return;
      }

      const outcome = await runProofWithTimeout(
        (signal) =>
          prove(source, writeProperties, pickRules, {
            ...(normalFindings !== undefined ? { normalFindings } : {}),
            onEvent: (ev) => {
              if (!run.done) pushEvent(runId, run, ev);
            },
            signal,
          }),
        timeoutMs,
      );

      if (outcome.kind === "timeout") {
        pushEvent(runId, run, {
          agent: "system",
          status: "failed",
          message: `proof timed out after ${Math.round(timeoutMs / 1000)}s`,
        });
        return;
      }

      if (outcome.kind === "error") {
        pushEvent(runId, run, {
          agent: "system",
          status: "failed",
          message: `run error: ${outcome.message}`,
        });
        return;
      }

      const result = outcome.result;
      if (result.detail === "No violation found") {
        pushEvent(runId, run, {
          agent: "system",
          status: "passed",
          message: "No violation found",
        });
        return;
      }

      pushEvent(runId, run, {
        agent: "system",
        status: result.passed ? "passed" : "failed",
        message: result.passed
          ? `proof passed after ${result.attempts} attempt(s)`
          : `proof failed after ${result.attempts} attempt(s)${result.detail ? `: ${result.detail}` : ""}`,
      });
    })()
      .catch((err: unknown) => {
        pushEvent(runId, run, {
          agent: "system",
          status: "failed",
          message: `run error: ${clientError(err, "internal run error")}`,
        });
      })
      .finally(() => {
        if (willRunDemo) {
          demoBusy = false;
        }
        if (!usingDefault) {
          customInFlight = Math.max(0, customInFlight - 1);
        }
        run.done = true;
        notifyAll(run);
        evictRuns();
      });

    return c.json({ runId }, 202);
  });

  app.post("/demo/reset", async (c) => {
    const authErr = requireAuth(c);
    if (authErr) return c.json({ error: authErr.error }, authErr.status);

    const clientKey = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const limited = rateLimit(clientKey, "reset");
    if (limited !== null) return c.json({ error: limited }, 429);

    if (demo === null) {
      return c.json({ error: "Live demo wallet not configured" }, 503);
    }
    if (demoBusy) {
      return c.json({ error: "A demo run is already in progress" }, 409);
    }
    demoBusy = true;
    try {
      const result = await demo.reset();
      return c.json(result, 200);
    } catch (err: unknown) {
      return c.json({ error: clientError(err, "demo reset failed") }, 500);
    } finally {
      demoBusy = false;
    }
  });

  app.get("/runs/:id/events", (c) => {
    const run = runs.get(c.req.param("id"));
    if (run === undefined) {
      return c.json({ error: "Run not found" }, 404);
    }

    return streamSSE(c, async (stream) => {
      let sent = 0;
      let aborted = false;
      let currentWake: (() => void) | undefined;

      stream.onAbort(() => {
        aborted = true;
        if (currentWake !== undefined) {
          run.wake.delete(currentWake);
          currentWake();
        }
      });

      while (!aborted) {
        while (sent < run.events.length && !aborted) {
          const event = run.events[sent]!;
          sent += 1;
          await stream.writeSSE({ data: JSON.stringify(event) });
        }

        if (run.done || aborted) break;

        await new Promise<void>((resolve) => {
          currentWake = resolve;
          run.wake.add(resolve);
        });
        currentWake = undefined;
      }

      if (!aborted) {
        // Explicit terminal event so clients do not treat mid-run disconnects as success.
        await stream.writeSSE({ event: "done", data: "{\"ok\":true}" });
      }
    });
  });

  return app;
}
