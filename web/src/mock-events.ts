import { RunEventSchema, type RunEvent } from "@firewall/shared";

const TEN_AVAX = "10000000000000000000";
const DRAIN_TX = "0x1111111111111111111111111111111111111111111111111111111111111111";
const BLOCK_TX = "0x2222222222222222222222222222222222222222222222222222222222222222";

/** MOCK projector story. The first event matches shared/examples/run-event.json. */
const MOCK_EVENT_INPUTS: RunEvent[] = [
  {
    runId: "run-foundation-example",
    time: "2026-12-18T11:45:00.000Z",
    agent: "system",
    status: "idle",
    message: "MOCK: foundation schema example. No run has started.",
    txHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
    ruleType: "NO_REENTRANCY",
    balanceWei: "0",
    target: "unprotected",
  },
  {
    runId: "run-mock-projector",
    time: "2026-12-18T11:45:01.000Z",
    agent: "system",
    status: "running",
    message: "MOCK: unprotected bank funded with 10 AVAX.",
    balanceWei: TEN_AVAX,
    target: "unprotected",
  },
  {
    runId: "run-mock-projector",
    time: "2026-12-18T11:45:02.000Z",
    agent: "system",
    status: "running",
    message: "MOCK: firewall bank funded with 10 AVAX.",
    balanceWei: TEN_AVAX,
    target: "protected",
  },
  {
    runId: "run-mock-projector",
    time: "2026-12-18T11:45:03.000Z",
    agent: "tester",
    status: "running",
    message: "MOCK: run started. The same call hits both banks.",
  },
  {
    runId: "run-mock-projector",
    time: "2026-12-18T11:45:04.000Z",
    agent: "tester",
    status: "drained",
    message: "MOCK: unprotected bank drained to 0.",
    txHash: DRAIN_TX,
    balanceWei: "0",
    target: "unprotected",
  },
  {
    runId: "run-mock-projector",
    time: "2026-12-18T11:45:05.000Z",
    agent: "defender",
    status: "blocked",
    message: "MOCK: firewall blocked the call.",
    txHash: BLOCK_TX,
    ruleType: "NO_REENTRANCY",
    balanceWei: TEN_AVAX,
    target: "protected",
  },
];

export const MOCK_LABEL = "MOCK";

export const MOCK_EVENTS: RunEvent[] = MOCK_EVENT_INPUTS.map((event) => RunEventSchema.parse(event));
