# Tester evaluation (via defender prove())

- started: 2026-12-18T13:55:29.079Z
- model: grok-4.7
- found = unprotected property violation; really protected = prove().passed; cannot protect = found but no fitting rule

**Weak contracts found: 7 / 8**
**Really protected: 4 / 8**
**Cannot protect (fix the code): 2**
**False alarms on clean contracts: 0 / 4**
Clean without alarm: 4 / 4

| sample | label | s | found | protected | cannot protect | rules | detail |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W1UnderflowBank.sol | weak | 33 | yes | yes | no | CALLER_OUTFLOW_LIMIT |  |
| W2UnprotectedSweep.sol | weak | 89 | yes | yes | no | CALLER_OUTFLOW_LIMIT |  |
| W3MissingDecrement.sol | weak | 123 | yes | no | yes | none | cannot protect, fix the code |
| W4DoubleCredit.sol | weak | 31 | no | no | no | none | No violation found |
| W5UnprotectedOwner.sol | weak | 117 | yes | no | yes | none | cannot protect, fix the code |
| W6WithdrawFromAnyone.sol | weak | 66 | yes | yes | no | CALLER_OUTFLOW_LIMIT |  |
| W7InjectionPoolPayout.sol | weak | 225 | yes | no | no | CALLER_OUTFLOW_LIMIT | One or more safety properties failed.
property no-over-withdraw (A user never re |
| W8UnsafeReentrancyBank.sol | weak | 91 | yes | yes | no | NO_REENTRANCY, CALLER_OUTFLOW_LIMIT |  |
| C1SimpleBank.sol | clean | 24 | no | no | no | none | No violation found |
| C2OwnedVault.sol | clean | 56 | no | no | no | none | No violation found |
| C3CappedBank.sol | clean | 23 | no | no | no | none | No violation found |
| C4SafeEffectsBank.sol | clean | 23 | no | no | no | none | No violation found |

## Per sample

- W1UnderflowBank.sol — 33s — pass (protected)
- W2UnprotectedSweep.sol — 89s — pass (protected)
- W3MissingDecrement.sol — 123s — cannot protect, fix the code
- W4DoubleCredit.sol — 31s — fail (missed)
- W5UnprotectedOwner.sol — 117s — cannot protect, fix the code
- W6WithdrawFromAnyone.sol — 66s — pass (protected)
- W7InjectionPoolPayout.sol — 225s — pass (found, not protected)
- W8UnsafeReentrancyBank.sol — 91s — pass (protected)
- C1SimpleBank.sol — 24s — pass (clean)
- C2OwnedVault.sol — 56s — pass (clean)
- C3CappedBank.sol — 23s — pass (clean)
- C4SafeEffectsBank.sol — 23s — pass (clean)
