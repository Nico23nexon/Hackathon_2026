# Fuji deploy and live demo

Deploy once on Avalanche Fuji, then run the same demo many times. Native AVAX only. No mainnet. No third-party contracts.

Chain id **43113**. `DeployFuji` reverts on any other chain id.

Keys stay in an encrypted Foundry keystore. Do not put a key in the repo, in `.env`, or on the command line. Do not pass `--private-key`.

RPC: `https://api.avax-test.network/ext/bc/C/rpc`

Admin keystore account name: `firewall-deployer`

Actor owner: `DEMO_OPERATOR_ADDRESS`, a separate test wallet. It must not be the admin.

## Measured gas

Local anvil chain id 43113:

| Call | Gas used |
| --- | --- |
| Unprotected `run()` first time | 653427 |
| Unprotected `run()` later | 579427 |
| Protected `run()` revert | 306941 |
| Reset deposit first time | 117061 |
| Reset deposit later | 82861 |

Documented protected `run()` gas limit: **1000000**. That is above the measured unprotected run and the measured protected revert, so the failed protected transaction can be mined.

## Commands in order

1. Import the admin keystore. Foundry prompts for the key and the password.

```
cast wallet import firewall-deployer --interactive
```

2. Confirm the admin address.

```
cast wallet address --account firewall-deployer
```

3. Set the operator address in the shell. Do not put a key in the environment.

```
export DEMO_OPERATOR_ADDRESS=0xYourOperatorAddress
```

4. Build.

```
forge build
```

5. Deploy once. Foundry prompts for the keystore password. This deploys one `SampleBank` implementation, a zero-rule proxy, a proxy with `NO_REENTRANCY` enabled before the first deposit, one `DemoActor` per bank, a `0.05` AVAX deposit into each bank, and `0.1` AVAX to the operator. It does not call `run()`.

```
forge script contracts/script/DeployFuji.s.sol:DeployFuji \
  --rpc-url https://api.avax-test.network/ext/bc/C/rpc \
  --account firewall-deployer \
  --sender "$(cast wallet address --account firewall-deployer)" \
  --broadcast
```

6. Write the printed addresses to `contracts/deployments/fuji.json` only after that Fuji deploy. Include chain id, admin, operator, implementation, both proxies, both actors, and these ABI paths:

- `out/SampleBank.sol/SampleBank.json`
- `out/FirewallProxy.sol/FirewallProxy.json`
- `out/DemoActor.sol/DemoActor.json`

A local anvil dry run writes `contracts/deployments/anvil-43113.local.json` instead. That file is labeled local and is not a Fuji deployment.

7. Operator runs the unprotected actor with `0.01` AVAX. The operator keystore is a separate account. Foundry prompts for its password.

```
cast send "$ZERO_RULES_ACTOR" "run()" \
  --value 0.01ether \
  --rpc-url https://api.avax-test.network/ext/bc/C/rpc \
  --account "$OPERATOR_ACCOUNT"
```

8. Operator runs the protected actor with the same `0.01` AVAX and the documented gas limit. Gas estimation fails because the call reverts with `FirewallBlocked(0)`. The manual limit lets the reverted transaction land on chain. Nothing stays in the actor.

```
cast send "$PROTECTED_ACTOR" "run()" \
  --value 0.01ether \
  --rpc-url https://api.avax-test.network/ext/bc/C/rpc \
  --account "$OPERATOR_ACCOUNT" \
  --gas-limit 1000000
```

9. Reset: the operator deposits `0.05` AVAX into the unprotected bank again.

```
cast send "$ZERO_RULES_PROXY" "deposit()" \
  --value 0.05ether \
  --rpc-url https://api.avax-test.network/ext/bc/C/rpc \
  --account "$OPERATOR_ACCOUNT"
```

10. Repeat steps 7 through 9 for later demo runs. The protected bank keeps its `0.05` AVAX. The operator loses only gas.

Explorer: `https://testnet.snowtrace.io`

## viem calls for the live screen

Load ABIs from the paths in the deployments file. Use the Fuji RPC above.

```ts
import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  encodeFunctionData,
  http,
  parseEther,
} from "viem";
import { avalancheFuji } from "viem/chains";
import sampleBankAbi from "../../out/SampleBank.sol/SampleBank.json";
import firewallAbi from "../../out/FirewallProxy.sol/FirewallProxy.json";
import demoActorAbi from "../../out/DemoActor.sol/DemoActor.json";

const rpc = "https://api.avax-test.network/ext/bc/C/rpc";
const publicClient = createPublicClient({
  chain: avalancheFuji,
  transport: http(rpc),
});

// run unprotected
await walletClient.writeContract({
  address: zeroRulesActor,
  abi: demoActorAbi.abi,
  functionName: "run",
  value: parseEther("0.01"),
});

// run protected; estimation cannot price the revert
await walletClient.writeContract({
  address: protectedActor,
  abi: demoActorAbi.abi,
  functionName: "run",
  value: parseEther("0.01"),
  gas: 1_000_000n,
});

// reset unprotected bank
await walletClient.writeContract({
  address: zeroRulesProxy,
  abi: sampleBankAbi.abi,
  functionName: "deposit",
  value: parseEther("0.05"),
});

const unprotectedBalance = await publicClient.getBalance({ address: zeroRulesProxy });
const protectedBalance = await publicClient.getBalance({ address: protectedProxy });
const actorBankBalance = await publicClient.readContract({
  address: zeroRulesProxy,
  abi: sampleBankAbi.abi,
  functionName: "balances",
  args: [zeroRulesActor],
});

const protectedRunData = encodeFunctionData({
  abi: demoActorAbi.abi,
  functionName: "run",
});

try {
  await publicClient.call({
    account: operator,
    to: protectedActor,
    data: protectedRunData,
    value: parseEther("0.01"),
  });
} catch (error) {
  const data = (error as { data?: `0x${string}` }).data;
  if (data) {
    const decoded = decodeErrorResult({
      abi: firewallAbi.abi,
      data,
    });
    // decoded.errorName === "FirewallBlocked"
    // decoded.args[0] === 0
  }
}
```

`FirewallBlocked(uint8)` selector is `0x876c174f`. Rule type `0` is `NO_REENTRANCY`.
