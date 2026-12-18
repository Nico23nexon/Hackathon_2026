# contracts

Local Foundry sources for the firewall proxy and the sample bank.

## FirewallProxy

Constructor:

```solidity
constructor(address implementation, address admin, bytes memory initData)
```

The constructor stores `implementation` and `admin`. If `initData` is empty, it skips the `delegatecall`. Otherwise it runs `initData` with `delegatecall` and bubbles any revert. That initializes the protected contract in the same transaction, so nobody can call `initialize()` first.

The proxy starts with zero rules. Only the admin enables them and sets their parameters.

Admin and inspection functions use the `firewall` prefix so they do not hide functions of the protected contract:

- `firewallAdmin()`
- `firewallImplementation()`
- `firewallSetRuleEnabled(uint8 ruleType, bool enabled)`
- `firewallSetMaxOutflowPerTx(uint256 maxWei)`
- `firewallSetMaxOutflowPerWindow(uint256 maxWei, uint256 windowSeconds)`
- `firewallSetRestrictedFunction(bytes4 selector, address[] allowed)`
- `firewallUpgradeTo(address newImplementation)`
- `firewallIsRuleEnabled(uint8 ruleType)`
- `firewallLastBalanceBefore()`
- `firewallMaxOutflowPerTx()`
- `firewallMaxOutflowPerWindow()`
- `firewallWindowSeconds()`
- `firewallRestrictedSelector()`
- `firewallIsRestrictedSelector(bytes4 selector)`
- `firewallIsRestrictedAllowed(address account)`
- `firewallIsRestrictedAllowed(bytes4 selector, address account)`
- `firewallCallerDeposited(address account)`
- `firewallCallerWithdrawn(address account)`
- `firewallRuleNoReentrancy()`
- `firewallRuleMaxOutflowPerTx()`
- `firewallRuleMaxOutflowPerWindow()`
- `firewallRuleCallerOutflowLimit()`
- `firewallRuleRestrictedFunction()`
- `firewallImplementationSlot()`
- `firewallAdminSlot()`
- `firewallStorageSlot()`
- `firewallTxOutflowSlot()`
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

`balanceBefore` is `address(this).balance - msg.value`. For `MAX_OUTFLOW_PER_TX`, `MAX_OUTFLOW_PER_WINDOW`, and `CALLER_OUTFLOW_LIMIT`, gross outflow of a call is `balanceBefore + msg.value + msg.value of nested calls - balanceAfter`, never below zero. Each caller is charged only the exclusive outflow of its own call, without nested calls. A parent frame subtracts the child's full outflow, exclusive plus nested amounts. `MAX_OUTFLOW_PER_TX` adds those exclusive amounts across every call in the same transaction, using transient storage.

`CALLER_OUTFLOW_LIMIT` records every caller's deposits and attributed outflow even while the rule is off, so an honest user who deposited earlier can still withdraw after the admin enables it.

`RESTRICTED_FUNCTION` ignores calldata shorter than 4 bytes, because those calls have no selector. Each restricted selector keeps its own allow-list. Setting one selector does not remove another.

## Setters

Only the admin may call these. Map Rule JSON from `shared/src/rule.ts` as follows.

### `firewallSetRuleEnabled(uint8 ruleType, bool enabled)`

Enables or disables one rule. `ruleType` is the `RULE_TYPES` index. Use this for every rule, including `NO_REENTRANCY` and `CALLER_OUTFLOW_LIMIT`, which have no extra parameters.

```json
{ "type": "NO_REENTRANCY" }
```

→ `firewallSetRuleEnabled(0, true)`

```json
{ "type": "CALLER_OUTFLOW_LIMIT" }
```

→ `firewallSetRuleEnabled(3, true)`

### `firewallSetMaxOutflowPerTx(uint256 maxWei)`

Sets the `MAX_OUTFLOW_PER_TX` cap in wei. `maxWei` is the JSON `maxWei` decimal string converted to `uint256`. Then enable the rule.

```json
{ "type": "MAX_OUTFLOW_PER_TX", "maxWei": "1000000000000000000" }
```

→ `firewallSetMaxOutflowPerTx(1000000000000000000)` then `firewallSetRuleEnabled(1, true)`

### `firewallSetMaxOutflowPerWindow(uint256 maxWei, uint256 windowSeconds)`

Sets the `MAX_OUTFLOW_PER_WINDOW` cap and tumbling window length. `windowSeconds` must be greater than zero. A new window starts on the first counted call and again once `windowSeconds` have passed. Then enable the rule.

```json
{ "type": "MAX_OUTFLOW_PER_WINDOW", "maxWei": "1000000000000000000", "windowSeconds": 60 }
```

→ `firewallSetMaxOutflowPerWindow(1000000000000000000, 60)` then `firewallSetRuleEnabled(2, true)`

### `firewallSetRestrictedFunction(bytes4 selector, address[] allowed)`

Adds or updates one `RESTRICTED_FUNCTION` selector and its non-empty allow-list. `selector` is the JSON `0x` plus 8 hex chars. `allowed` is the JSON address list. Calling this for a new selector leaves earlier selectors in place. Calling it again for the same selector replaces only that selector's allow-list. Then enable the rule. Repeat the setter once per Rule JSON object.

```json
{ "type": "RESTRICTED_FUNCTION", "selector": "0x2e1a7d4d", "allowed": ["0x0000000000000000000000000000000000000001"] }
```

→ `firewallSetRestrictedFunction(0x2e1a7d4d, [0x0000000000000000000000000000000000000001])` then `firewallSetRuleEnabled(4, true)`

## View calls

If the mutability probe fails, the proxy does not `delegatecall` on the mutable path. It `STATICCALL`s `firewallStaticDelegate(bytes)`, which `delegatecall`s the implementation. The EVM then rejects any state change. On that path `msg.sender` inside the implementation is the proxy, not the original caller. A mutable call to `firewallStaticDelegate(bytes)` reverts with `MutableStaticDelegate()`.

## SampleBank

`SampleBank` is the local native-AVAX regression target. `withdraw()` updates balances after the external call and bubbles the callee revert data. The implementation constructor locks `initialize()` so strangers cannot initialize the implementation. Protected use goes through the proxy constructor `initData`.
