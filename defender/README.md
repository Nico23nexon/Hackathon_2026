# @firewall/defender

Local Foundry sandbox runner for FIREWALL safety properties against `FirewallProxy`.

## Quick Start

```bash
pnpm --filter @firewall/defender check
pnpm --filter @firewall/defender typecheck
```

## Sandbox & `testSource` Contract (for `tester/`)

Each call to `runTest` builds an isolated temp Foundry workspace with `ffi = false`, `fs_permissions = []`, `offline = true`, a 60 s timeout, and a stripped env (`PATH`, `HOME`, `NO_COLOR` only).

### Workspace Layout

| File | Contents |
| --- | --- |
| `src/Target.sol` | Submitted contract source verbatim |
| `src/FirewallProxy.sol` | Copied from `contracts/src/FirewallProxy.sol` |
| `test/Harness.sol` | Generated `abstract contract Harness is Test` |
| `test/<findingId>.t.sol` | `Finding.testSource` |

### `Harness` Interface

```solidity
abstract contract Harness is Test {
    function deployTarget(bytes memory creationCode, bytes memory initData)
        internal
        returns (address target);

    function deployReentrantCaller(address target, bytes memory secondCall)
        internal
        returns (ReentrantCaller);
}

contract ReentrantCaller {
    constructor(address target_, bytes memory secondCall_);
    function execute(bytes calldata setupCall) external payable;
    // receive() repeats secondCall up to 20 times, catching inner reverts.
}
```

- **Plain mode (`rules === undefined`):** `deployTarget` deploys `impl` from `creationCode` and wraps it in `new FirewallProxy(impl, address(this), initData)` with **zero rules enabled**.
- **Protected mode (`rules` provided):** `deployTarget` deploys the same `FirewallProxy`, then calls the admin setters for every rule in `rules`:
  - `NO_REENTRANCY` → `firewallSetRuleEnabled(0, true)`
  - `MAX_OUTFLOW_PER_TX` → `firewallSetMaxOutflowPerTx(maxWei)` + `firewallSetRuleEnabled(1, true)`
  - `MAX_OUTFLOW_PER_WINDOW` → `firewallSetMaxOutflowPerWindow(maxWei, windowSeconds)` + `firewallSetRuleEnabled(2, true)`
  - `CALLER_OUTFLOW_LIMIT` → `firewallSetRuleEnabled(3, true)`
  - `RESTRICTED_FUNCTION` → `firewallSetRestrictedFunction(selector, allowed)` + `firewallSetRuleEnabled(4, true)`

The **same `testSource`** runs unchanged in both plain and protected mode.

### Rules for `testSource`

1. Declare `// SPDX-License-Identifier: MIT` and `pragma solidity 0.8.28;`.
2. Import `{Harness} from "./Harness.sol";` and `{<ContractName>} from "../src/Target.sol";`.
3. Name the test contract `<PascalFindingId>PropertyTest is Harness` (matching `testContractName(findingId)`).
4. Deploy **only** via `deployTarget(type(X).creationCode, initData)` (`abi.encodeCall(X.initialize, (...))` when `initialize` exists, otherwise `""`). If the constructor takes arguments, append `abi.encode(...)` to `creationCode`.
5. Returning normally (`held: true`) means the property or normal-use check passed. Use `try/catch` when a revert (such as `FirewallBlocked`) is an expected safe outcome.
6. Finding IDs starting with `normal-` denote normal-use checks; all other finding IDs are safety properties.
7. Forbidden in `testSource` and `source`: `vm.ffi`, `vm.env*`, file cheatcodes, fork/RPC/broadcast cheatcodes, and `vm.etch`.

### Minimal Example

```solidity
// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Harness} from "./Harness.sol";
import {SampleBank} from "../src/Target.sol";

contract DepositBoundPropertyTest is Harness {
    SampleBank private bank;

    function setUp() public {
        address deployed = deployTarget(
            type(SampleBank).creationCode,
            abi.encodeCall(SampleBank.initialize, ())
        );
        bank = SampleBank(payable(deployed));
    }

    function testFuzz_userCanWithdrawOwnDeposit(uint256 amount) public {
        amount = bound(amount, 1, 10 ether);
        address bob = makeAddr("bob");
        vm.deal(bob, amount);
        vm.prank(bob);
        bank.deposit{value: amount}();
        vm.prank(bob);
        bank.withdraw();
        assertEq(bob.balance, amount);
    }
}
```

## API Reference

### `runTest(input: RunTestInput): Promise<TestResult>`

Runs `forge test --json --offline --match-path test/<findingId>.t.sol`.

- `held`: `true` iff at least one test ran and every test returned `Success`.
- `runs`: sum of `Fuzz`/`Invariant` runs (`1` per unit test).
- `detail`: populated on failure with `INVALID_FINDING_ID`, `NO_TEST_SOURCE`, `FORBIDDEN_CHEATCODE`, `UNSUPPORTED_RULE`, `COMPILE_ERROR`, `TIMEOUT`, `NO_TESTS_RUN`, or failing test names/reasons.

### `prove(source, writeProperties, pickRules, options?): Promise<ProofResult>`

Runs the plain baseline on all findings (`unprotected`), then iterates up to 4 attempts:

1. Requires at least one property finding **and** at least one `normal-` finding with `testSource`.
2. Requires at least one real property failure without rules (`COMPILE_ERROR`, `TIMEOUT`, `RUNNER_ERROR`, `FORBIDDEN_CHEATCODE` do not count). If every baseline property holds, stops immediately with `detail: "No violation found"`.
3. Calls `pickRules(source, findings, feedback)` and runs every finding behind `FirewallProxy` in parallel.
4. Passes when all properties hold **and** all `normal-` checks hold.
5. On failure, passes failing findings and details back as `feedback`. Whenever `writeProperties` rewrites tests, the unprotected baseline runs again before picking rules.

## Server API (`defender/server/`)

Starts on `PORT` (default `8787`) via `pnpm --filter @firewall/defender run server`. `loadServerAgents()` loads `writeProperties` and `pickRules` from `tester/src/index.ts` when available and falls back to `MOCK` stand-ins in `server/agents.ts` otherwise (`"MOCK agents:"` is emitted only when using the fallback).

### `POST /runs`

Starts a proof run asynchronously and returns a `runId`.

**Body (JSON):**
- `{}` — runs the `MOCK` agents against `contracts/src/SampleBank.sol`.
- `{ "source": "<solidity>" }` — runs against the submitted contract (`1..100000` chars).

**Responses:**
- `202`: `{ "runId": "<uuid>" }`
- `400`: `{ "error": "<validation message>" }`

### `GET /runs/:id/events`

Streams validated `RunEvent` JSON objects over Server-Sent Events (`data: <json>\n\n`), replaying prior events before streaming live ones and closing once the run finishes.

**Parameters:**
| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | Run ID returned by `POST /runs` |

**Responses:**
- `200`: `text/event-stream` of `RunEvent` payloads (`target` and `ruleType` reflect real Foundry runs; `txHash` and `balanceWei` stay omitted because no on-chain transaction runs here).
- `404`: `{ "error": "Run not found" }`

**Example:**

```bash
RUN_ID=$(curl -s -X POST http://127.0.0.1:8787/runs -H 'content-type: application/json' -d '{}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).runId)")
curl -sN "http://127.0.0.1:8787/runs/$RUN_ID/events"
```

### Live Demo Mode (`POST /runs {}` & `POST /demo/reset`)

The `server` script runs `tsx --env-file-if-exists=../.env server/index.ts` (and `server/index.ts` also calls `process.loadEnvFile` on the root `.env` if present). When `contracts/deployments/fuji.json` (with `DEMO_OPERATOR_PRIVATE_KEY`) or `contracts/deployments/anvil-43113.local.json` (with `DEMO_ENABLED=1` or `DEMO_OPERATOR_PRIVATE_KEY`) is configured:

- `POST /runs {}` runs the full story in one SSE stream: first the Foundry proof loop with `tester/` Grok agents on `SampleBank` (red unprotected → rule picked → green protected), then `DemoActor.run()` with `0.01` AVAX on both proxies.
- Before the on-chain demo, if `zeroRulesProxy` holds less than `0.05` AVAX, the server resets it with a `0.05` AVAX deposit and emits that event first (never reporting `drained` on an empty bank).
- Protected outcomes emit `blocked` **only** when the transaction reverted **and** `FirewallBlocked(uint8)` decoded; otherwise they emit `failed`.
- Only one demo run or reset executes at a time (`409 Conflict` otherwise).
- `POST /runs { "source": "<solidity>" }` runs the Foundry proof loop only.
- `POST /demo/reset` deposits `0.05` AVAX back into `zeroRulesProxy`.

Env vars: `DEMO_OPERATOR_PRIVATE_KEY`, `DEMO_DEPLOYMENTS_PATH`, `DEMO_RPC_URL`, `DEMO_ENABLED=1` (local Anvil only).

## Decision Log

- **Plain mode uses zero-rule `FirewallProxy`**: aligns with `contracts/` (`new FirewallProxy` starts with zero rules) so constructor `initData` behavior is identical between plain and protected runs.
- **`normal-` ID prefix**: distinguishes normal-use checks from safety properties without altering `@firewall/shared` schemas.
- **Local `sandbox-layout.ts` copy**: mirrors `tester/src/sandbox-layout.ts` (`TARGET_PATH`, `HARNESS_PATH`, `testPath`, `testContractName`) without coupling `@firewall/defender` to `@firewall/tester`.
- **No `txHash` / `balanceWei` fabrication**: Foundry tests run locally without RPC; chain fields remain unset.
