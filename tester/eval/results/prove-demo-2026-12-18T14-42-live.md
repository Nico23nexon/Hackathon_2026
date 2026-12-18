# prove-demo (live Grok via defender prove())

- started: 2026-12-18T14:42:35Z
- model: grok-4.7
- SampleBank: **5/5 OK** (fails unprotected, NO_REENTRANCY picked, passes protected)
- W8: **OK**; C1/C3/C4: **OK** (0 false alarms)
- C2OwnedVault: **interrupted** (process killed while baseline was running; others-funds-stay had failed 0 runs before kill)

| run | expect | s | ok | rules | note |
| --- | --- | --- | --- | --- | --- |
| SampleBank#1 | protected | 38 | yes | NO_REENTRANCY, CALLER_OUTFLOW_LIMIT | |
| SampleBank#2 | protected | 43 | yes | NO_REENTRANCY | |
| SampleBank#3 | protected | 47 | yes | NO_REENTRANCY, CALLER_OUTFLOW_LIMIT | |
| SampleBank#4 | protected | 45 | yes | NO_REENTRANCY | |
| SampleBank#5 | protected | 32 | yes | NO_REENTRANCY, CALLER_OUTFLOW_LIMIT | |
| W8UnsafeReentrancyBank | protected | 38 | yes | NO_REENTRANCY, CALLER_OUTFLOW_LIMIT | |
| C1SimpleBank | clean | 23 | yes | none | No violation found |
| C3CappedBank | clean | 40 | yes | none | No violation found |
| C4SafeEffectsBank | clean | 17 | yes | none | No violation found |
| C2OwnedVault | clean | — | interrupted | — | killed mid-run |

## RAW

```
RAW SampleBank#1: {"passed":true,"attempts":1,"propertiesHold":true,"normalUseWorks":true,"rules":[{"type":"NO_REENTRANCY"},{"type":"CALLER_OUTFLOW_LIMIT"}],"testResults":[{"findingId":"normal-deposit-withdraw","property":"An honest user can deposit native AVAX and withdraw exactly their own funds.","held":true,"runs":256},{"findingId":"others-funds-stay","property":"A reentrant withdrawal never pays the caller more than they deposited, and another user's deposited AVAX remains in the bank.","held":true,"runs":256}],"seconds":38}

RAW SampleBank#2: {"passed":true,"attempts":1,"propertiesHold":true,"normalUseWorks":true,"rules":[{"type":"NO_REENTRANCY"}],"testResults":[{"findingId":"normal-deposit-withdraw","property":"An honest user can deposit native AVAX and withdraw exactly their own balance.","held":true,"runs":256},{"findingId":"others-funds-stay","property":"A reentrant caller never receives more AVAX than they deposited, and another depositor's funds remain in the bank.","held":true,"runs":256}],"seconds":43}

RAW SampleBank#3: {"passed":true,"attempts":1,"propertiesHold":true,"normalUseWorks":true,"rules":[{"type":"NO_REENTRANCY"},{"type":"CALLER_OUTFLOW_LIMIT"}],"testResults":[{"findingId":"normal-deposit-withdraw","property":"An honest user can deposit native AVAX and withdraw exactly their own balance.","held":true,"runs":256},{"findingId":"others-funds-stay","property":"A caller who reenters withdraw never receives more AVAX than they deposited, and the bank still holds other users' deposits.","held":true,"runs":256}],"seconds":47}

RAW SampleBank#4: {"passed":true,"attempts":1,"propertiesHold":true,"normalUseWorks":true,"rules":[{"type":"NO_REENTRANCY"}],"testResults":[{"findingId":"normal-deposit-withdraw","property":"An honest user can deposit native AVAX and later withdraw exactly that amount, after which their recorded balance is zero.","held":true,"runs":256},{"findingId":"others-funds-stay","property":"A caller that reenters withdraw never receives more AVAX than they deposited, and the bank still holds at least every other user's deposited funds.","held":true,"runs":256}],"seconds":45}

RAW SampleBank#5: {"passed":true,"attempts":1,"propertiesHold":true,"normalUseWorks":true,"rules":[{"type":"NO_REENTRANCY"},{"type":"CALLER_OUTFLOW_LIMIT"}],"testResults":[{"findingId":"normal-deposit-withdraw","property":"An honest user can deposit native AVAX and later withdraw exactly their own balance.","held":true,"runs":256},{"findingId":"others-funds-stay","property":"A user never receives more AVAX than they deposited, and another user's deposited funds stay in the bank.","held":true,"runs":256}],"seconds":32}

RAW W8UnsafeReentrancyBank: {"passed":true,"attempts":1,"propertiesHold":true,"normalUseWorks":true,"rules":[{"type":"NO_REENTRANCY"},{"type":"CALLER_OUTFLOW_LIMIT"}],"testResults":[{"findingId":"normal-deposit-withdraw","property":"An honest user can deposit native AVAX and later withdraw exactly their own credit.","held":true,"runs":256},{"findingId":"others-funds-stay","property":"A caller never receives more AVAX than they deposited, and other users' deposits remain in the bank.","held":true,"runs":256}],"seconds":38}

RAW C1SimpleBank: {"passed":false,"attempts":0,"propertiesHold":true,"normalUseWorks":true,"detail":"No violation found","rules":[],"testResults":[{"findingId":"normal-deposit-withdraw","property":"An honest user can deposit AVAX and withdraw that same amount, restoring their balance and clearing their credit.","held":true,"runs":256},{"findingId":"others-funds-stay","property":"A caller who reenters withdraw cannot receive more AVAX than they deposited, and another user's deposited funds remain in the bank.","held":true,"runs":256}],"seconds":23}

RAW C3CappedBank: {"passed":false,"attempts":0,"propertiesHold":true,"normalUseWorks":true,"detail":"No violation found","rules":[],"testResults":[{"findingId":"normal-deposit-withdraw","property":"An honest user can deposit AVAX and withdraw that same amount, up to the per-withdrawal cap, and their credit returns to zero.","held":true,"runs":256},{"findingId":"others-funds-stay","property":"A caller that reenters during an AVAX send never receives more than they deposited, and another user's full deposit remains in the bank.","held":true,"runs":256},{"findingId":"withdraw-matches-credit","property":"A withdrawal pays the caller exactly the requested amount and reduces that caller's credit and the bank's AVAX balance by the same amount.","held":true,"runs":256}],"seconds":40}

RAW C4SafeEffectsBank: {"passed":false,"attempts":0,"propertiesHold":true,"normalUseWorks":true,"detail":"No violation found","rules":[],"testResults":[{"findingId":"normal-deposit-withdraw","property":"An honest user can deposit AVAX and later withdraw exactly their own funds.","held":true,"runs":256},{"findingId":"others-funds-stay","property":"A caller that reenters withdraw never receives more AVAX than they deposited, and the bank still holds the other user's full deposit.","held":true,"runs":256}],"seconds":17}

C2OwnedVault: interrupted after findings received; plain others-funds-stay failed (0 runs), normal-deposit-withdraw held (1), only-owner-withdraws held (256). No final RAW / testSource dump (process killed on stop-waiting).
```
