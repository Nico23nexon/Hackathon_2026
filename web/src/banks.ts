import type { RuleType } from "@firewall/shared";
import type { DemoRunEvent } from "./run-event.js";

export type BankView = {
  balanceWei: string | null;
  drained: boolean;
  blocked: boolean;
  ruleType: RuleType | null;
  txHash: string | null;
};

export type BankBalances = {
  unprotectedWei: string | null;
  protectedWei: string | null;
};

function emptyBank(balanceWei: string | null = null): BankView {
  return {
    balanceWei,
    drained: false,
    blocked: false,
    ruleType: null,
    txHash: null,
  };
}

function bankFor(
  target: DemoRunEvent["target"],
  unprotected: BankView,
  protectedBank: BankView,
): BankView | null {
  if (target === "unprotected") return unprotected;
  if (target === "protected") return protectedBank;
  return null;
}

/** Seed balances come from GET /state. Events may update them later. */
export function banksFromEvents(
  events: readonly DemoRunEvent[],
  seed: BankBalances = { unprotectedWei: null, protectedWei: null },
): {
  unprotected: BankView;
  protected: BankView;
} {
  const unprotected = emptyBank(seed.unprotectedWei);
  const protectedBank = emptyBank(seed.protectedWei);

  for (const event of events) {
    const side = bankFor(event.target, unprotected, protectedBank);
    if (side && event.balanceWei !== undefined) {
      side.balanceWei = event.balanceWei;
    }

    if (event.status === "drained") {
      const drainedSide = side ?? unprotected;
      drainedSide.drained = true;
      if (event.txHash !== undefined) drainedSide.txHash = event.txHash;
    }

    if (event.status === "blocked") {
      const blockedSide = event.target === "unprotected" ? unprotected : protectedBank;
      blockedSide.blocked = true;
      if (event.ruleType !== undefined) blockedSide.ruleType = event.ruleType;
      if (event.txHash !== undefined) blockedSide.txHash = event.txHash;
    }
  }

  return { unprotected, protected: protectedBank };
}
