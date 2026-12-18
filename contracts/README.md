# contracts

Local Foundry sources for the firewall proxy and the sample bank.

## FirewallProxy

Constructor:

```solidity
constructor(address implementation, address admin, bytes memory initData)
```

The constructor stores `implementation` and `admin`. If `initData` is empty, it skips the `delegatecall`. Otherwise it runs `initData` with `delegatecall` and bubbles any revert. That initializes the protected contract in the same transaction, so nobody can call `initialize()` first.

The proxy starts with zero rules. Only the admin enables them.

Admin and inspection functions use the `firewall` prefix so they do not hide functions of the protected contract:

- `firewallAdmin()`
- `firewallImplementation()`
- `firewallSetRuleEnabled(uint8 ruleType, bool enabled)`
- `firewallUpgradeTo(address newImplementation)`
- `firewallIsRuleEnabled(uint8 ruleType)`
- `firewallLastBalanceBefore()`
- `firewallRuleNoReentrancy()`
- `firewallImplementationSlot()`
- `firewallAdminSlot()`
- `firewallStorageSlot()`
- `firewallProbeMutable()`
- `firewallStaticDelegate(bytes data)`

`firewallProbeMutable()` and `firewallStaticDelegate(bytes)` accept calls only from the proxy itself. `firewallStaticDelegate(bytes)` also reverts with `MutableStaticDelegate()` when it runs in a mutable context, so a protected contract cannot self-call it and skip the rules.

## ruleType

`ruleType` is the index of the rule name in `RULE_TYPES` from `shared/src/rule.ts`:

| Index | Name |
| --- | --- |
| 0 | `NO_REENTRANCY` |
| 1 | `MAX_OUTFLOW_PER_TX` |
| 2 | `MAX_OUTFLOW_PER_WINDOW` |
| 3 | `CALLER_OUTFLOW_LIMIT` |
| 4 | `RESTRICTED_FUNCTION` |

A violated rule reverts with `FirewallBlocked(uint8 ruleType)`.

## View calls

If the mutability probe fails, the proxy does not `delegatecall` on the mutable path. It `STATICCALL`s `firewallStaticDelegate(bytes)`, which `delegatecall`s the implementation. The EVM then rejects any state change. On that path `msg.sender` inside the implementation is the proxy, not the original caller. A mutable call to `firewallStaticDelegate(bytes)` reverts with `MutableStaticDelegate()`.

## SampleBank

`SampleBank` is the local native-AVAX regression target. `withdraw()` updates balances after the external call and bubbles the callee revert data. The implementation constructor locks `initialize()` so strangers cannot initialize the implementation. Protected use goes through the proxy constructor `initData`.
