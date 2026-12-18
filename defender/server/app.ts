import { randomUUID } from "node:crypto";
import { RunEventSchema, type RunEvent } from "@firewall/shared";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { sampleBankFindings, sampleBankSource } from "../src/fixtures.js";
import { prove, type PickRules, type ProofEvent, type WriteProperties } from "../src/prove.js";
import type { DemoController } from "./demo.js";

const SAMPLE_BANK_NORMAL_FINDINGS = sampleBankFindings.filter((f) => f.id.startsWith("normal-"));

export interface CreateAppOptions {
  isMockAgents?: boolean;
  demo?: DemoController | null;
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
      message: usingDefault ? `${startPrefix} using SampleBank` : startPrefix,
    });

    const normalFindings = usingDefault ? SAMPLE_BANK_NORMAL_FINDINGS : undefined;
    void (async () => {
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

      if (!result.passed) {
        pushEvent(runId, run, {
          agent: "system",
          status: "failed",
          message: `proof failed after ${result.attempts} attempt(s)${result.detail ? `: ${result.detail}` : ""}`,
        });
        return;
      }

      if (willRunDemo && demo !== null) {
        pushEvent(runId, run, {
          agent: "system",
          status: "running",
          message: demo.local ? "Proof passed — starting local Anvil demo" : "Proof passed — starting Fuji live demo",
        });
        await demo.run((ev) => pushEvent(runId, run, ev));
        pushEvent(runId, run, {
          agent: "system",
          status: "passed",
          message: "Proof and live demo completed",
        });
        return;
      }

      pushEvent(runId, run, {
        agent: "system",
        status: "passed",
        message: `proof passed after ${result.attempts} attempt(s)`,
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
