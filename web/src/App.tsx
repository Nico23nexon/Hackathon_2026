import { useEffect, useRef, useState } from "react";
import { banksFromEvents, type BankBalances, type BankView } from "./banks.js";
import { explorerTxUrl, formatAvax, formatTime } from "./format.js";
import type { DemoRunEvent } from "./run-event.js";
import { DEMO_STEPS, progressFromEvents, type DemoStepId } from "./steps.js";
import { useBalances } from "./use-balances.js";
import { useLiveRun } from "./use-live-run.js";
import { useStepClock } from "./use-step-clock.js";

export function App() {
  const { balances: loaded, error: balanceError, clearError } = useBalances();
  const [seed, setSeed] = useState<BankBalances>({
    unprotectedWei: null,
    protectedWei: null,
  });
  const balances: BankBalances = {
    unprotectedWei: seed.unprotectedWei ?? loaded.unprotectedWei,
    protectedWei: seed.protectedWei ?? loaded.protectedWei,
  };

  const { events, running, error: runError, start } = useLiveRun(setSeed);
  const banks = banksFromEvents(events, balances);
  const progress = progressFromEvents(events, running);
  const seconds = useStepClock(progress.active);

  const hasSeedBalances = seed.unprotectedWei !== null && seed.protectedWei !== null;
  const hasLoadedBalances = loaded.unprotectedWei !== null && loaded.protectedWei !== null;
  // A later successful GET /state drops the page-load failure (#20). Until then the
  // failure stays a one-line note, never the red banner.
  useEffect(() => {
    if (hasSeedBalances || hasLoadedBalances) clearError();
  }, [hasSeedBalances, hasLoadedBalances, clearError]);
  const stateMissing = Boolean(balanceError) && !hasSeedBalances && !hasLoadedBalances;

  return (
    <main className="screen">
      <header className="top">
        <p className="wordmark">FIREWALL</p>
        <button type="button" className="run" onClick={start} disabled={running}>
          {running ? "Running…" : "Run live demo"}
        </button>
      </header>
      {runError ? (
        <p className="connection-error" role="alert">
          {runError}
        </p>
      ) : null}
      {stateMissing ? (
        <p className="state-note">
          Balances will update from the live run until GET /state is available.
        </p>
      ) : null}
      <ProgressLine lit={progress.lit} active={progress.active} seconds={seconds} />
      <div className="columns">
        <BankPanel title="Without firewall" bank={banks.unprotected} tone="unprotected" />
        <Feed events={events} />
        <BankPanel title="With firewall" bank={banks.protected} tone="protected" />
      </div>
    </main>
  );
}

function ProgressLine({
  lit,
  active,
  seconds,
}: {
  lit: ReadonlySet<DemoStepId>;
  active: DemoStepId | null;
  seconds: number;
}) {
  return (
    <ol className="progress" aria-label="Demo progress">
      {DEMO_STEPS.map((step, index) => {
        const on = lit.has(step.id);
        const current = active === step.id;
        return (
          <li
            key={step.id}
            className={[
              "progress-step",
              on ? "progress-on" : "",
              current ? "progress-active" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {index > 0 ? <span className="progress-sep" aria-hidden="true" /> : null}
            <span className="progress-label">{step.label}</span>
            {current ? (
              <span className="progress-live" aria-live="polite">
                <span className="progress-pulse" aria-hidden="true" />
                <span className="progress-seconds">{seconds}s</span>
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function BankPanel({
  title,
  bank,
  tone,
}: {
  title: string;
  bank: BankView;
  tone: "unprotected" | "protected";
}) {
  const balance = bank.balanceWei === null ? "Loading" : formatAvax(bank.balanceWei);

  return (
    <section className={`bank bank-${tone}`} aria-label={title}>
      <p className="bank-kicker">{title}</p>
      <p className="balance" aria-live="polite">
        {balance}
        {bank.balanceWei === null ? null : <span className="unit"> AVAX</span>}
      </p>
      <EndState bank={bank} />
    </section>
  );
}

function EndState({ bank }: { bank: BankView }) {
  if (bank.blocked) {
    return (
      <div className="end">
        <p className="end-name end-blocked">BLOCKED</p>
        {bank.ruleType ? <p className="rule">{bank.ruleType}</p> : null}
        {bank.txHash ? <ExplorerLink txHash={bank.txHash} /> : null}
      </div>
    );
  }

  if (bank.drained) {
    return (
      <div className="end">
        <p className="end-name end-drained">DRAINED</p>
        {bank.txHash ? <ExplorerLink txHash={bank.txHash} /> : null}
      </div>
    );
  }

  return <div className="end end-empty" aria-hidden="true" />;
}

function ExplorerLink({ txHash }: { txHash: string }) {
  return (
    <a className="explorer" href={explorerTxUrl(txHash)} target="_blank" rel="noreferrer">
      Fuji explorer
    </a>
  );
}

function Feed({ events }: { events: readonly DemoRunEvent[] }) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTop = list.scrollHeight;
  }, [events]);

  return (
    <section className="center" aria-label="Live feed">
      <h2 className="feed-title">Live feed</h2>
      <ol className="feed" ref={listRef} aria-live="polite">
        {events.length === 0 ? <li className="feed-empty">Waiting for run events.</li> : null}
        {events.map((event, index) => (
          <li key={`${event.time}-${event.status}-${index}`}>
            <time dateTime={event.time}>{formatTime(event.time)}</time>{" "}
            <span className={`status status-${event.status}`}>{event.status.toUpperCase()}</span>
            {event.step ? <span className="feed-step"> {event.step}</span> : null}
            <span className="feed-message"> {event.message}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
