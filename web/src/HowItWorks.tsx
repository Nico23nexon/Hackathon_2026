import { useEffect, useRef } from "react";

/** Plain explainer overlay. Static text and inline drawings only, no run data. */
export function HowItWorks({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="info-backdrop" onClick={onClose}>
      <section
        className="info"
        role="dialog"
        aria-modal="true"
        aria-labelledby="info-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="info-head">
          <h2 id="info-title">
            AI finds the bug. <span>Foundry proves it. A rule blocks it.</span>
          </h2>
          <button type="button" className="run-quiet" ref={closeRef} onClick={onClose}>
            Close
          </button>
        </div>

        <ol className="info-steps">
          <li>
            <ReadPicture />
            <h3>1. Read</h3>
            <p>Grok reads the contract and writes safety tests, like “nobody gets more than they put in”.</p>
          </li>
          <li>
            <ProvePicture />
            <h3>2. Prove the bug</h3>
            <p>Foundry runs each test for real. A bug only counts when a test fails.</p>
          </li>
          <li>
            <RulePicture />
            <h3>3. Pick a rule</h3>
            <p>Grok picks from five fixed rules. The same test must now pass, and normal use must still work.</p>
          </li>
          <li>
            <AttackPicture />
            <h3>4. Attack both</h3>
            <p>Two identical banks on Avalanche Fuji get the same attack. Only one has the firewall.</p>
          </li>
        </ol>

        <div className="info-attack">
          <LoopPicture />
          <div>
            <h3>What is the attack?</h3>
            <p>
              The bank sends the money first and updates its books afterwards. The attacker calls withdraw again
              before the books are updated, until the bank is empty. This is called reentrancy. The firewall sits in
              front of the bank and stops the second call.
            </p>
          </div>
        </div>

        <p className="info-limits">
          Testnet prototype, not audited. For new or upgradeable contracts. It does not stop every attack: if no rule
          fits, fix the code. On Fuji the reentrancy rule is preset. The AI picks and proves it here, but does not
          activate it on-chain.
        </p>
      </section>
    </div>
  );
}

function ReadPicture() {
  return (
    <svg viewBox="0 0 200 110" aria-hidden="true">
      <rect className="p-card" x="30" y="12" width="66" height="86" rx="7" />
      <path className="p-line" d="M42 30h42M42 43h30M42 69h36M42 82h24" />
      <path className="p-amber" d="M42 56h42" />
      <path className="p-line" d="M104 55h22m-7-6 7 6-7 6" />
      <rect className="p-card" x="134" y="30" width="44" height="50" rx="7" />
      <path className="p-blue" d="m144 46 5 5 9-10M144 66l5 5 9-10" />
      <path className="p-line" d="M164 47h7M164 67h7" />
    </svg>
  );
}

function ProvePicture() {
  return (
    <svg viewBox="0 0 200 110" aria-hidden="true">
      <rect className="p-card" x="24" y="16" width="152" height="78" rx="8" />
      <path className="p-green" d="m40 38 6 6 11-12" />
      <path className="p-line" d="M70 38h84" />
      <path className="p-red" d="m41 66 14 14m0-14L41 80" />
      <path className="p-red" d="M70 73h60" />
      <path className="p-line" d="M24 55h152" />
    </svg>
  );
}

function RulePicture() {
  return (
    <svg viewBox="0 0 200 110" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} className={i === 0 ? "p-picked" : "p-card"} x={18} y={10 + i * 19} width="76" height="14" rx="4" />
      ))}
      <path className="p-line" d="M102 17h18c8 0 12 6 12 14" />
      <path className="p-shield" d="M140 34l28 10v20c0 17-12 27-28 33-16-6-28-16-28-33V44z" />
      <path className="p-green" d="m128 64 9 9 16-18" />
    </svg>
  );
}

function AttackPicture() {
  return (
    <svg viewBox="0 0 200 110" aria-hidden="true">
      <rect className="p-redbox" x="18" y="22" width="74" height="66" rx="8" />
      <rect className="p-greenbox" x="108" y="22" width="74" height="66" rx="8" />
      <text className="p-text p-red-text" x="55" y="52">0</text>
      <text className="p-small p-red-text" x="55" y="74">DRAINED</text>
      <text className="p-text p-green-text" x="145" y="52">0.05</text>
      <text className="p-small p-green-text" x="145" y="74">BLOCKED</text>
    </svg>
  );
}

function LoopPicture() {
  return (
    <svg viewBox="0 0 420 130" aria-hidden="true">
      <rect className="p-card" x="10" y="28" width="96" height="78" rx="9" />
      <text className="p-small p-plain" x="58" y="70">ATTACKER</text>
      <rect className="p-card" x="314" y="28" width="96" height="78" rx="9" />
      <text className="p-small p-plain" x="362" y="70">BANK</text>
      <path className="p-line" d="M112 40h192m-8-6 8 6-8 6" />
      <text className="p-small p-plain" x="160" y="31">1. withdraw</text>
      <path className="p-amber" d="M304 68H112m8-6-8 6 8 6" />
      <text className="p-small p-amber-text" x="162" y="59">2. money out</text>
      <path className="p-red" d="M112 94h100" />
      <text className="p-small p-red-text" x="160" y="111">3. once more</text>
      <rect className="p-wall" x="216" y="8" width="22" height="106" rx="5" />
      <path className="p-red" d="m246 88 12 12m0-12-12 12" />
      <text className="p-small p-green-text" x="227" y="128">FIREWALL</text>
    </svg>
  );
}
