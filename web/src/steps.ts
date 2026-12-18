/** Labels for the projector. Matching RunEvent.step ids come from owner D. */
export const DEMO_STEPS = [
  { id: "read_contract", label: "Reads contract" },
  { id: "write_test", label: "Writes test" },
  { id: "find_bug", label: "Finds bug" },
  { id: "pick_rule", label: "Picks rule" },
  { id: "prove", label: "Proves it" },
  { id: "live_attack", label: "Live attack" },
] as const;

export type DemoStepId = (typeof DEMO_STEPS)[number]["id"];

const STEP_IDS = new Set<string>(DEMO_STEPS.map((step) => step.id));

export function isDemoStepId(value: unknown): value is DemoStepId {
  return typeof value === "string" && STEP_IDS.has(value);
}

const STEP_LABELS: Readonly<Record<DemoStepId, string>> = {
  read_contract: "Reads contract",
  write_test: "Writes test",
  find_bug: "Finds bug",
  pick_rule: "Picks rule",
  prove: "Proves it",
  live_attack: "Live attack",
};

/** Projector label for a RunEvent.step id. */
export function stepLabel(step: DemoStepId): string {
  return STEP_LABELS[step];
}

export type DemoProgress = {
  lit: ReadonlySet<DemoStepId>;
  /** Latest step from the stream. Cleared when the run is not active. */
  active: DemoStepId | null;
};

/** Light a step only when a RunEvent carries that step id. */
export function progressFromEvents(
  events: readonly { step?: string }[],
  running: boolean,
): DemoProgress {
  const lit = new Set<DemoStepId>();
  let active: DemoStepId | null = null;

  for (const event of events) {
    if (!isDemoStepId(event.step)) continue;
    lit.add(event.step);
    active = event.step;
  }

  return { lit, active: running ? active : null };
}
