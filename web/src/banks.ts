import type { RuleType, RunEvent } from "@firewall/shared";

export type BankView = {
  balanceWei: string | null;
  drained: boolean;
  blocked: boolean;
  ruleType: RuleType | null;
  txHash: string | null;
};

function emptyBank(): BankView {
  return {
    balanceWei: null,
    drained: false,
    blocked: false,
    ruleType: null,
    txHash: null,
  };
}

function bankFor(target: RunEvent["target"], unprotected: BankView, protectedBank: BankView): BankView | null {
  if (target === "unprotected") return unprotected;
  if (target === "protected") return protectedBank;
  return null;
}

/** Latest balance and end state for each bank, taken only from RunEvent fields. */
export function banksFromEvents(events: readonly RunEvent[]): {
  unprotected: BankView;
  protected: BankView;
} {
  const unprotected = emptyBank();
  const protectedBank = emptyBank();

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
