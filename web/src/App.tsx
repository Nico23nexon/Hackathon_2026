import { useEffect, useRef } from "react";
import type { RunEvent } from "@firewall/shared";
import { banksFromEvents, type BankView } from "./banks.js";
import { explorerTxUrl, formatAvax, formatTime } from "./format.js";
import { useLiveRun } from "./use-live-run.js";

export function App() {
  const { events, running, error, start } = useLiveRun();
  const banks = banksFromEvents(events);
  const phase = error ? "error" : running ? "running" : events.length > 0 ? "live" : "waiting";

  return (
    <main className="screen">
      <header className="top">
        <p className="wordmark">FIREWALL</p>
        <p className={`phase phase-${phase}`}>{phase.toUpperCase()}</p>
      </header>
      {error ? (
        <p className="connection-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="columns">
        <BankPanel
          title="Unprotected bank"
          target="unprotected"
          bank={banks.unprotected}
          tone="unprotected"
        />
        <Feed events={events} playing={running} onStart={start} />
        <BankPanel
          title="Bank with firewall"
          target="protected"
          bank={banks.protected}
          tone="protected"
        />
      </div>
    </main>
  );
}

function BankPanel({
  title,
  target,
  bank,
  tone,
}: {
  title: string;
  target: "unprotected" | "protected";
  bank: BankView;
  tone: "unprotected" | "protected";
}) {
  const balance = bank.balanceWei === null ? "—" : formatAvax(bank.balanceWei);

  return (
    <section className={`bank bank-${tone}`} aria-label={title}>
      <p className="bank-kicker">{title}</p>
      <p className="target">target: {target}</p>
      <p className="balance" aria-live="polite">
        {balance}
        <span className="unit"> AVAX</span>
      </p>
      <p className="wei">balanceWei {bank.balanceWei ?? "—"}</p>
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

  return null;
}

function ExplorerLink({ txHash }: { txHash: string }) {
  return (
    <a className="explorer" href={explorerTxUrl(txHash)} target="_blank" rel="noreferrer">
      Fuji explorer
    </a>
  );
}

function Feed({
  events,
  playing,
  onStart,
}: {
  events: readonly RunEvent[];
  playing: boolean;
  onStart: () => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTop = list.scrollHeight;
  }, [events]);

  return (
    <section className="center" aria-label="Run">
      <button type="button" className="run" onClick={onStart} disabled={playing}>
        {playing ? "Running…" : "Run test"}
      </button>
      <h2 className="feed-title">Live feed</h2>
      <ol className="feed" ref={listRef} aria-live="polite">
        {events.length === 0 ? <li className="feed-empty">Waiting for run events.</li> : null}
        {events.map((event, index) => (
          <li key={`${event.time}-${event.status}-${index}`}>
            <time dateTime={event.time}>{formatTime(event.time)}</time>{" "}
            <span className={`status status-${event.status}`}>{event.status.toUpperCase()}</span>
            {event.target ? <span className="feed-target"> {event.target}</span> : null}
            <span className="feed-message"> {event.message}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
