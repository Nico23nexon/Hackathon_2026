import { RunEventSchema } from "@firewall/shared";
import type { BankBalances } from "./banks.js";
import type { DemoRunEvent } from "./run-event.js";
import { isDemoStepId } from "./steps.js";

/** Owner D's HTTP server. Override with VITE_DEFENDER_URL. */
export const DEFAULT_DEFENDER_URL = "http://127.0.0.1:8787";

export function defenderBaseUrl(): string {
  const configured = import.meta.env.VITE_DEFENDER_URL;
  if (typeof configured === "string" && configured.trim() !== "") {
    return configured.replace(/\/$/, "");
  }
  return DEFAULT_DEFENDER_URL;
}

export class DefenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DefenderError";
  }
}

const weiAmount = /^[0-9]+$/;

/** Owner D: GET /state returns both bank balances. */
export async function fetchState(signal?: AbortSignal): Promise<BankBalances> {
  const url = `${defenderBaseUrl()}/state`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { accept: "application/json" },
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new DefenderError(`Cannot reach the defender server at ${url}.`);
  }

  if (!response.ok) {
    throw new DefenderError(`GET /state failed (${response.status}) at ${url}.`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new DefenderError(`Defender response from ${url} was not JSON.`);
  }

  const balances = readBalances(body);
  if (balances === null) {
    throw new DefenderError(`Defender response from ${url} did not include both balances.`);
  }
  return balances;
}

function readBalances(body: unknown): BankBalances | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as Record<string, unknown>;

  const direct = pairFromFields(record.unprotectedWei, record.protectedWei);
  if (direct) return direct;

  const nested = pairFromBanks(record.unprotected, record.protected);
  if (nested) return nested;

  if (typeof record.balances === "object" && record.balances !== null) {
    const balances = record.balances as Record<string, unknown>;
    return (
      pairFromFields(balances.unprotectedWei, balances.protectedWei) ??
      pairFromFields(balances.unprotected, balances.protected) ??
      pairFromBanks(balances.unprotected, balances.protected)
    );
  }

  return null;
}

function pairFromFields(unprotected: unknown, protectedWei: unknown): BankBalances | null {
  if (typeof unprotected !== "string" || !weiAmount.test(unprotected)) return null;
  if (typeof protectedWei !== "string" || !weiAmount.test(protectedWei)) return null;
  return { unprotectedWei: unprotected, protectedWei };
}

function pairFromBanks(unprotected: unknown, protectedBank: unknown): BankBalances | null {
  return pairFromFields(readBankWei(unprotected), readBankWei(protectedBank));
}

function readBankWei(value: unknown): string | null {
  if (typeof value === "string" && weiAmount.test(value)) return value;
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.balanceWei === "string" && weiAmount.test(record.balanceWei)) {
    return record.balanceWei;
  }
  if (typeof record.balance === "string" && weiAmount.test(record.balance)) {
    return record.balance;
  }
  return null;
}

export async function createRun(signal: AbortSignal): Promise<string> {
  const url = `${defenderBaseUrl()}/runs`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      body: "{}",
      signal,
    });
  } catch {
    throw new DefenderError(`Cannot reach the defender server at ${url}.`);
  }

  if (!response.ok) {
    throw new DefenderError(`POST /runs failed (${response.status}) at ${url}.`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new DefenderError(`Defender response from ${url} was not JSON.`);
  }

  const runId = readRunId(body);
  if (runId === null) {
    throw new DefenderError(`Defender response from ${url} did not include a run id.`);
  }
  return runId;
}

function readRunId(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  if ("runId" in body && typeof body.runId === "string" && body.runId.length > 0) return body.runId;
  if ("id" in body && typeof body.id === "string" && body.id.length > 0) return body.id;
  return null;
}

export function subscribeRunEvents(
  runId: string,
  handlers: {
    onEvent: (event: DemoRunEvent) => void;
    onStreamError: (message: string) => void;
    onDone: () => void;
  },
): () => void {
  const url = `${defenderBaseUrl()}/runs/${encodeURIComponent(runId)}/events`;
  const source = new EventSource(url);
  let opened = false;
  let received = false;

  const onData = (message: Event) => {
    if (!(message instanceof MessageEvent)) return;
    let json: unknown;
    try {
      json = JSON.parse(String(message.data));
    } catch {
      handlers.onStreamError(`Defender event from ${url} was not JSON.`);
      return;
    }
    const parsed = RunEventSchema.safeParse(json);
    if (!parsed.success) {
      handlers.onStreamError(`Defender event from ${url} does not match RunEvent.`);
      return;
    }
    received = true;
    handlers.onEvent(attachStep(parsed.data, json));
  };

  source.onopen = () => {
    opened = true;
  };
  source.onmessage = onData;
  source.addEventListener("run", onData);
  source.onerror = () => {
    source.close();
    if (!received) {
      const reason = opened
        ? `The defender event stream disconnected (${url}).`
        : `Cannot reach the defender event stream at ${url}.`;
      handlers.onStreamError(reason);
      return;
    }
    handlers.onDone();
  };

  return () => {
    source.close();
  };
}

function attachStep(event: DemoRunEvent, raw: unknown): DemoRunEvent {
  if (typeof raw !== "object" || raw === null || !("step" in raw)) return event;
  if (!isDemoStepId(raw.step)) return event;
  return { ...event, step: raw.step };
}
