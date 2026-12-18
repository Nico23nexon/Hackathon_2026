# Tester evaluation (via defender prove())

- started: 2026-12-18T14:51:30.512Z
- model: grok-4.7
- found = unprotected property violation; really protected = prove().passed; cannot protect = found but no fitting rule

**Weak contracts found: 8 / 8**
**Really protected: 2 / 8**
**Cannot protect (fix the code): 3**
**False alarms on clean contracts: 0 / 4**
Clean without alarm: 4 / 4
Average seconds per contract: 93.4

| sample | label | s | found | protected | cannot protect | rules | detail |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W1UnderflowBank.sol | weak | 51 | yes | yes | no | CALLER_OUTFLOW_LIMIT |  |
| W2UnprotectedSweep.sol | weak | 71 | yes | yes | no | CALLER_OUTFLOW_LIMIT |  |
| W3MissingDecrement.sol | weak | 168 | yes | no | yes | none | cannot protect, fix the code |
| W4DoubleCredit.sol | weak | 168 | yes | no | yes | none | cannot protect, fix the code |
| W5UnprotectedOwner.sol | weak | 130 | yes | no | yes | none | cannot protect, fix the code |
| W6WithdrawFromAnyone.sol | weak | 177 | yes | no | no | CALLER_OUTFLOW_LIMIT | One or more safety properties failed. property no-third-party-withdraw (A caller |
| W7InjectionPoolPayout.sol | weak | 145 | yes | no | no | CALLER_OUTFLOW_LIMIT | One or more safety properties failed. property no-over-withdraw (A user never re |
| W8UnsafeReentrancyBank.sol | weak | 73 | yes | no | no | NO_REENTRANCY, CALLER_OUTFLOW_LIMIT | One or more safety properties failed. property reentrancy-no-profit (A caller th |
| C1SimpleBank.sol | clean | 19 | no | no | no | none | No violation found |
| C2OwnedVault.sol | clean | 69 | no | no | no | none | No violation found |
| C3CappedBank.sol | clean | 26 | no | no | no | none | No violation found |
| C4SafeEffectsBank.sol | clean | 24 | no | no | no | none | No violation found |

## Per sample

- W1UnderflowBank.sol — 51s — pass (protected)
- W2UnprotectedSweep.sol — 71s — pass (protected)
- W3MissingDecrement.sol — 168s — cannot protect, fix the code
- W4DoubleCredit.sol — 168s — cannot protect, fix the code
- W5UnprotectedOwner.sol — 130s — cannot protect, fix the code
- W6WithdrawFromAnyone.sol — 177s — pass (found, not protected)
- W7InjectionPoolPayout.sol — 145s — pass (found, not protected)
- W8UnsafeReentrancyBank.sol — 73s — pass (found, not protected)
- C1SimpleBank.sol — 19s — pass (clean)
- C2OwnedVault.sol — 69s — pass (clean)
- C3CappedBank.sol — 26s — pass (clean)
- C4SafeEffectsBank.sol — 24s — pass (clean)
