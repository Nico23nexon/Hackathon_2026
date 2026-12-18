import { randomUUID } from "node:crypto";
import { RunEventSchema, type ProofResult, type RunEvent } from "@firewall/shared";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { sampleBankFindings, sampleBankSource } from "../src/fixtures.js";
import { prove, type PickRules, type ProofEvent, type WriteProperties } from "../src/prove.js";
import { readDemoBalances, type DemoBalances, type DemoController } from "./demo.js";

const SAMPLE_BANK_NORMAL_FINDINGS = sampleBankFindings.filter((f) => f.id.startsWith("normal-"));
const DEFAULT_AI_TIMEOUT_MS = 120_000;

export interface CreateAppOptions {
  isMockAgents?: boolean;
  demo?: DemoController | null;
  readBalances?: () => Promise<DemoBalances | null>;
  aiTimeoutMs?: number;
}

function parseCreateRunBody(raw: unknown): { source?: string } | string {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return "Request body must be a JSON object";
  }
  const source = (raw as Record<string, unknown>).source;
  if (source === undefined) return {};
  if (typeof source !== "string" || source.length < 1 || source.length > 100_000) {
    return "source must be a non-empty string up to 100000 chars";
  }
  return { source };
}

interface RunState {
  events: RunEvent[];
  done: boolean;
  wake: Set<() => void>;
}

function notifyAll(run: RunState): void {
  for (const fn of run.wake) fn();
  run.wake.clear();
}

type TimedProofOutcome =
  | { kind: "result"; result: ProofResult }
  | { kind: "timeout" }
  | { kind: "error"; message: string };

async function runProofWithTimeout(
  runProof: () => Promise<ProofResult>,
  timeoutMs: number,
): Promise<TimedProofOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<TimedProofOutcome>((resolve) => {
    timer = setTimeout(() => resolve({ kind: "timeout" }), timeoutMs);
  });
  const proofPromise: Promise<TimedProofOutcome> = runProof()
    .then((result): TimedProofOutcome => ({ kind: "result", result }))
    .catch((err: unknown): TimedProofOutcome => ({
      kind: "error",
      message: err instanceof Error ? err.message : String(err),
    }));
  try {
    return await Promise.race([proofPromise, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function createApp(
  writeProperties: WriteProperties,
  pickRules: PickRules,
  options?: CreateAppOptions,
): Hono {
  const app = new Hono();
  app.use("*", cors());

  // shortcut: in-memory runs and single-process demo lock; fine for single-server demo.
  const runs = new Map<string, RunState>();
  const isMock = options?.isMockAgents ?? false;
  const demo = options?.demo ?? null;
  const aiTimeoutMs = options?.aiTimeoutMs ?? DEFAULT_AI_TIMEOUT_MS;
  const loadBalances =
    options?.readBalances ?? (() => (demo !== null ? demo.readBalances() : readDemoBalances()));
  let demoBusy = false;

  function pushEvent(runId: string, run: RunState, event: ProofEvent): void {
    const validated = RunEventSchema.parse({
      runId,
      time: new Date().toISOString(),
      ...event,
    });
    run.events.push(validated);
    notifyAll(run);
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
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 503);
    }
  };

  app.get("/state", handleState);
  app.get("/balances", handleState);

  app.post("/runs", async (c) => {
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
    if (willRunDemo) {
      demoBusy = true;
    }

    const runId = randomUUID();
    const run: RunState = { events: [], done: false, wake: new Set() };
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

    void (async () => {
      if (willRunDemo && demo !== null) {
        let aiActive = true;
        const outcome = await runProofWithTimeout(
          () =>
            prove(source, writeProperties, pickRules, {
              ...(normalFindings !== undefined ? { normalFindings } : {}),
              onEvent: (ev) => {
                if (aiActive) pushEvent(runId, run, ev);
              },
            }),
          aiTimeoutMs,
        );
        aiActive = false;

        const targetLabel = demo.local ? "local Anvil" : "Fuji";
        if (outcome.kind === "timeout") {
          pushEvent(runId, run, {
            agent: "system",
            status: "failed",
            step: "live_attack",
            message: `AI proof did not finish within ${Math.round(aiTimeoutMs / 1000)}s — continuing to ${targetLabel} live demo`,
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

      const result = await prove(source, writeProperties, pickRules, {
        ...(normalFindings !== undefined ? { normalFindings } : {}),
        onEvent: (ev) => pushEvent(runId, run, ev),
      });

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
        const message = err instanceof Error ? err.message : String(err);
        pushEvent(runId, run, {
          agent: "system",
          status: "failed",
          message: `run error: ${message}`,
        });
      })
      .finally(() => {
        if (willRunDemo) {
          demoBusy = false;
        }
        run.done = true;
        notifyAll(run);
      });

    return c.json({ runId }, 202);
  });

  app.post("/demo/reset", async (c) => {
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
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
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
    });
  });

  return app;
}
