import { useCallback, useEffect, useRef, useState } from "react";
import { banksFromEvents, type BankBalances, type BankView } from "./banks.js";
import { contractResultFromRun, contractResultLabel } from "./contract-result.js";
import { HowItWorks } from "./HowItWorks.js";
import { explorerTxUrl, formatAvax, formatTime } from "./format.js";
import { CONTRACT_EXAMPLES } from "./examples.js";
import type { DemoRunEvent } from "./run-event.js";
import { DEMO_STEPS, progressFromEvents, stepLabel, type DemoStepId } from "./steps.js";
import { useBalances } from "./use-balances.js";
import { useLiveRun } from "./use-live-run.js";
import { useStepClock } from "./use-step-clock.js";

const COUNTDOWN_MS = 720;
const MAX_SOURCE_CHARS = 100_000;

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type Theme = "dark" | "light";

function readTheme(): Theme {
  try {
    return window.localStorage.getItem("theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT" || target.isContentEditable;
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

  const { events, running, error: runError, kind, start, startContract } = useLiveRun(setSeed);
  const banks = banksFromEvents(events, balances);
  const progress = progressFromEvents(events, running);
  const seconds = useStepClock(progress.active);

  const [feedExpanded, setFeedExpanded] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const [source, setSource] = useState("");
  const [infoOpen, setInfoOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(readTheme);
  const closeInfo = useCallback(() => setInfoOpen(false), []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("theme", theme);
    } catch {
      // The theme still applies to this page when storage is unavailable.
    }
  }, [theme]);

  const hasSeedBalances = seed.unprotectedWei !== null && seed.protectedWei !== null;
  const hasLoadedBalances = loaded.unprotectedWei !== null && loaded.protectedWei !== null;
  // Soft note while GET /state is missing; balances still come from live events. Cleared once
  // /state (or a successful start refresh) provides balances — never a large red banner (#20).
  const stateMissing = Boolean(balanceError) && !hasSeedBalances && !hasLoadedBalances;
  const showBankEnds = kind !== "contract";
  const contractResult =
    kind === "contract" ? contractResultFromRun(events, runError, running) : null;

  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        if (panelOpen) {
          if (running) return;
          event.preventDefault();
          setPanelOpen(false);
          return;
        }
        if (feedExpanded) {
          event.preventDefault();
          setFeedExpanded(false);
        }
        return;
      }
      if (event.key !== "f" && event.key !== "F") return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      setFeedExpanded((open) => !open);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [feedExpanded, panelOpen, running]);

  function runDemo(): void {
    setPanelOpen(false);
    start();
  }

  function checkContract(): void {
    const trimmed = source.trim();
    if (trimmed === "" || running) return;
    startContract(source);
  }

  return (
    <main
      className={[
        "screen",
        feedExpanded && !panelOpen ? "screen-feed-expanded" : "",
        panelOpen ? "screen-panel-open" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <header className="top">
        <p className="wordmark">DRAINPROOF</p>
        <div className="top-actions">
          <button type="button" className="run-quiet" onClick={() => setInfoOpen(true)}>
            How it works
          </button>
          <button
            type="button"
            className="run-quiet"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? "Light mode" : "Dark mode"}
          </button>
          <button
            type="button"
            className="run-quiet"
            onClick={() => setPanelOpen(true)}
            disabled={running}
          >
            Test your own contract
          </button>
          <button type="button" className="run" onClick={runDemo} disabled={running}>
            {running && kind !== "contract" ? "Running…" : "Run live demo"}
          </button>
        </div>
      </header>
      {runError && kind !== "contract" ? (
        <p className="connection-error" role="alert">
          {runError}
        </p>
      ) : null}
      {stateMissing && !panelOpen ? (
        <p className="state-note">
          Balances will update from the live run until GET /state is available.
        </p>
      ) : null}
      <ProgressLine lit={progress.lit} active={progress.active} seconds={seconds} />
      {panelOpen ? (
        <ContractPanel
          source={source}
          running={running}
          checking={running && kind === "contract"}
          result={contractResult === null ? null : contractResultLabel(contractResult)}
          onSource={setSource}
          onCheck={checkContract}
          onClose={() => {
            if (!running) setPanelOpen(false);
          }}
        />
      ) : (
        <div className="banks">
          <BankPanel
            title="Without firewall"
            bank={banks.unprotected}
            tone="unprotected"
            showEnd={showBankEnds}
          />
          <BankPanel
            title="With firewall"
            bank={banks.protected}
            tone="protected"
            showEnd={showBankEnds}
          />
        </div>
      )}
      <Feed
        events={events}
        expanded={feedExpanded && !panelOpen}
        canExpand={!panelOpen}
        onExpanded={setFeedExpanded}
      />
      {infoOpen ? <HowItWorks onClose={closeInfo} /> : null}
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
  showEnd,
}: {
  title: string;
  bank: BankView;
  tone: "unprotected" | "protected";
  showEnd: boolean;
}) {
  return (
    <section
      className={`bank bank-${tone}${showEnd && bank.drained ? " bank-is-drained" : ""}${showEnd && bank.blocked ? " bank-is-blocked" : ""}`}
      aria-label={title}>
      <p className="bank-kicker">{title}</p>
      <p className="balance" aria-live="polite">
        <AnimatedBalance balanceWei={bank.balanceWei} />
      </p>
      {showEnd ? <EndState bank={bank} /> : <div className="end end-empty" aria-hidden="true" />}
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

function ContractPanel({
  source,
  running,
  checking,
  result,
  onSource,
  onCheck,
  onClose,
}: {
  source: string;
  running: boolean;
  checking: boolean;
  result: string | null;
  onSource: (value: string) => void;
  onCheck: () => void;
  onClose: () => void;
}) {
  return (
    <section className="contract-panel" aria-label="Test your own contract">
      <div className="contract-head">
        <h2 className="contract-title">Test your own contract</h2>
        <button type="button" className="feed-toggle" onClick={onClose} disabled={running}>
          Close
        </button>
      </div>
      <div className="example-row">
        {CONTRACT_EXAMPLES.map((example) => (
          <button
            key={example.id}
            type="button"
            className="example-btn"
            onClick={() => onSource(example.source)}
            disabled={running}
          >
            {example.label}
          </button>
        ))}
      </div>
      <textarea
        className="contract-source"
        value={source}
        onChange={(event) => onSource(event.target.value)}
        maxLength={MAX_SOURCE_CHARS}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        aria-label="Solidity source"
        placeholder="Paste one Solidity file here."
        disabled={running}
      />
      <p className="contract-hint">
        Solidity 0.8.28, one file, native AVAX, initialize() instead of a constructor
      </p>
      <p className="contract-hint">Local analysis only. Not an audit.</p>
      <div className="contract-actions">
        <button
          type="button"
          className="run"
          onClick={onCheck}
          disabled={running || source.trim() === ""}
        >
          {checking ? "Checking…" : "Check contract"}
        </button>
        {result ? (
          <p className="contract-result" role="status">
            {result}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function Feed({
  events,
  expanded,
  canExpand,
  onExpanded,
}: {
  events: readonly DemoRunEvent[];
  expanded: boolean;
  canExpand: boolean;
  onExpanded: (open: boolean) => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const followRef = useRef(true);
  const [jumpVisible, setJumpVisible] = useState(false);
  const visible = expanded ? events : events.slice(-3);

  function atBottom(list: HTMLOListElement): boolean {
    return list.scrollHeight - list.scrollTop - list.clientHeight <= 28;
  }

  function jumpToLatest(): void {
    const list = listRef.current;
    followRef.current = true;
    setJumpVisible(false);
    if (!list) return;
    list.scrollTop = list.scrollHeight;
  }

  useEffect(() => {
    followRef.current = true;
    setJumpVisible(false);
  }, [expanded]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (followRef.current) {
      list.scrollTop = list.scrollHeight;
      setJumpVisible(false);
      return;
    }
    setJumpVisible(!atBottom(list));
  }, [events, expanded, visible.length]);

  return (
    <section
      className={["center", expanded ? "center-expanded" : "center-collapsed"].join(" ")}
      aria-label="Live feed"
    >
      <div className="feed-head">
        <h2 className="feed-title">Live feed</h2>
        {canExpand ? (
          <button
            type="button"
            className="feed-toggle"
            onClick={() => onExpanded(!expanded)}
            aria-expanded={expanded}
          >
            {expanded ? "Collapse" : "Expand"}
          </button>
        ) : null}
      </div>
      <ol
        className="feed"
        ref={listRef}
        aria-live="polite"
        onScroll={() => {
          const list = listRef.current;
          if (!list) return;
          const following = atBottom(list);
          followRef.current = following;
          setJumpVisible(!following);
        }}
      >
        {events.length === 0 ? <li className="feed-empty">Waiting for run events.</li> : null}
        {visible.map((event, index) => (
          <li key={`${event.time}-${event.status}-${expanded ? index : events.length - visible.length + index}`}>
            <time dateTime={event.time}>{formatTime(event.time)}</time>{" "}
            <span className={`status status-${event.status}`}>{event.status.toUpperCase()}</span>
            {event.step ? <span className="feed-step"> {stepLabel(event.step)}</span> : null}
            <span className="feed-message"> {event.message}</span>
          </li>
        ))}
      </ol>
      {jumpVisible ? (
        <button type="button" className="jump-latest" onClick={jumpToLatest}>
          Jump to latest
        </button>
      ) : null}
    </section>
  );
}
