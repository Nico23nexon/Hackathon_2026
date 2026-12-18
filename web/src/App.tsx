import { useEffect, useRef, useState } from "react";
import { banksFromEvents, type BankBalances, type BankView } from "./banks.js";
import { explorerTxUrl, formatAvax, formatTime } from "./format.js";
import type { DemoRunEvent } from "./run-event.js";
import { DEMO_STEPS, progressFromEvents, type DemoStepId } from "./steps.js";
import { useBalances } from "./use-balances.js";
import { useLiveRun } from "./use-live-run.js";
import { useStepClock } from "./use-step-clock.js";

const COUNTDOWN_MS = 720;

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function App() {
  const { balances: loaded, error: balanceError } = useBalances();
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
  // Soft note while GET /state is missing; balances still come from live events. Cleared once
  // /state (or a successful start refresh) provides balances — never a large red banner (#20).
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
      <div className="banks">
        <BankPanel title="Without firewall" bank={banks.unprotected} tone="unprotected" />
        <BankPanel title="With firewall" bank={banks.protected} tone="protected" />
      </div>
      <Feed events={events} />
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
  return (
    <section className={`bank bank-${tone}`} aria-label={title}>
      <p className="bank-kicker">{title}</p>
      <p className="balance" aria-live="polite">
        <AnimatedBalance balanceWei={bank.balanceWei} />
      </p>
      <EndState bank={bank} />
    </section>
  );
}

/** Display-only countdown derived from the existing bank.balanceWei prop. */
function AnimatedBalance({ balanceWei }: { balanceWei: string | null }) {
  const shown = useAnimatedWei(balanceWei);

  if (shown === null) {
    return <>Loading</>;
  }

  return (
    <>
      {formatAvax(shown)}
      <span className="unit"> AVAX</span>
    </>
  );
}

function useAnimatedWei(balanceWei: string | null): string | null {
  const [shown, setShown] = useState<string | null>(balanceWei);
  const shownRef = useRef<string | null>(balanceWei);
  shownRef.current = shown;

  useEffect(() => {
    if (balanceWei === null) {
      setShown(null);
      return;
    }

    const fromWei = shownRef.current;
    if (fromWei === null || fromWei === balanceWei || prefersReducedMotion()) {
      setShown(balanceWei);
      return;
    }

    const startWei = BigInt(fromWei);
    const endWei = BigInt(balanceWei);
    if (startWei === endWei) {
      setShown(balanceWei);
      return;
    }

    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / COUNTDOWN_MS);
      const eased = 1 - (1 - t) ** 3;
      const progress = BigInt(Math.round(eased * 10_000));
      const current = startWei + ((endWei - startWei) * progress) / 10_000n;
      setShown(current.toString());
      if (t < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        setShown(balanceWei);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [balanceWei]);

  return shown;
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
    <a className="explorer" href={explorerTxUrl(txHash)} target="_blank" rel="noopener noreferrer">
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
