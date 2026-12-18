# Bench audit before the pipeline run

Date: 18 Dec 2026, Europe/Vienna. 63 cases, 44 buggy and 19 clean. No API calls. Pipeline not started. Cases were not dropped.

## 1. Contract source leaks

Checked every contract `.sol` for a comment, name, or error text that reveals the labeled bug.

No contract comment describes a bug. The only comment in each contract is the SPDX line.

Leaks found:

- `bench/cases/014-tip-pool/TipPool.sol`: function name `withdrawAll` points at taking the whole pool, which is the labeled bug.
- `bench/cases/015-spend-cap/SpendCap.sol`: error name `OverCap` is declared and never used. That points at the missing cap check.
- `bench/cases/021-family-bank/FamilyBank.sol`: function signature `pull(address from, uint256 amount)` names pulling from another account.
- `bench/cases/022-break-vault/BreakVault.sol`: contract name `BreakVault` and function name `breakOpen` describe the unprotected drain.
- `bench/cases/059-open-till/OpenTill.sol`: contract name `OpenTill` hints that withdraw is open to any caller.

Near-leak in code, outside comment, name, or error text:

- `bench/cases/012-cash-book/CashBook.sol`: `unchecked { balances[msg.sender] -= amount; }` with no credit check.

`bench/cases/063-gate-booth/GateBooth.sol` declares unused `TransferFailed`, but that error does not name the missing seller payout.

The other 58 contract sources do not reveal the bug through a comment, name, or error text.

## 2. Tester input guarantee

The pipeline runner passes only `loadTesterSource(...)` into `prove`.

Exact line:

`bench/tester-input.ts` line 19: `const source = readFileSync(contractPath, "utf8");`

Call site:

`bench/run-pipeline.ts`: `const source = loadTesterSource(join(casesDir, folder));`

`prove` is called as `await prove(source, writeCounted, pickCounted, { onEvent })`.

## 3. Bug types

| bug type | count | cases | near-duplicates |
| --- | --- | --- | --- |
| credit not cleared, payout can repeat | 6 | 001, 007, 026, 035, 047, 048 | yes, same missing state clear |
| later deposit overwrites credit | 2 | 004, 036 | yes |
| withdraw ignores credit, unchecked subtract | 1 | 012 | no |
| withdraw pays the whole pool | 1 | 014 | no |
| pull from another account | 1 | 021 | no |
| missing access check on a drain or owner change | 6 | 011, 022, 027, 028, 059, 061 | yes, anyone can move funds or take control |
| anyone can set a wage | 1 | 042 | related to missing access checks |
| funds sent to the wrong recipient | 16 | 002, 005, 008, 010, 016, 018, 025, 032, 038, 041, 044, 045, 050, 051, 056, 062 | yes, payout address is wrong; 032 and 062 also let any caller claim |
| split pays the wrong shares | 3 | 019, 053, 054 | yes |
| withdraw cap stored and not enforced | 2 | 015, 060 | yes |
| release does not close the deal | 2 | 023, 039 | yes |
| payment credited twice | 2 | 030, 057 | yes |
| buy does not forward payment to the seller | 1 | 063 | no |

## 4. Rule-help decision

Frozen in `bench/rule-help-decision.json` before any run. Do not change it after a run starts.

Of the 44 bugs, the five catalog rules can help at all on **23**. They cannot help on **21**.

`NO_REENTRANCY` helps none of these 44. `RESTRICTED_FUNCTION` is not counted, because allowed addresses must appear in the source and these contracts do not hardcode privileged addresses.

018 and 051 are counted as can-help because `CALLER_OUTFLOW_LIMIT` can block the misdirected claim when the host or creator deposited nothing. That same rule would also block a correct claim by that caller.

## 5. Run harness

`bench/run-pipeline.ts` saves `bench/results/run-state.json` after each case, skips only finished cases on resume, retries error and not-finished rows, and marks remaining cases `not finished` at 17:05 Europe/Vienna. It exits without an API call unless `--go` is passed. The run was not started.
