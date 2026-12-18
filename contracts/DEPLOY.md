# Fuji deploy

Scripts for our own `SampleBank` and `FirewallProxy` on Avalanche Fuji only. Native AVAX. No mainnet. No third-party contracts.

Chain id **43113**. Both scripts revert on any other chain id.

Keys stay in an encrypted Foundry keystore. Do not put a key in the repo, in `.env`, or on the command line. Do not pass `--private-key`.

## Keystore

Create or import a keystore interactively. Foundry prompts for the key and the password. Nothing secret is typed on the command line:

```
cast wallet import fuji --interactive
```

Confirm the address:

```
cast wallet address --account fuji
```

Set `FUJI_RPC_URL` in the shell to a Fuji RPC URL you already have. Do not commit it.

## Deploy

`DeployFuji` deploys one `SampleBank` implementation and one `FirewallProxy`. The proxy constructor runs `initialize()`. The proxy starts with zero rules. The keystore address is the admin.

```
forge script contracts/script/DeployFuji.s.sol:DeployFuji \
  --rpc-url "$FUJI_RPC_URL" \
  --account fuji \
  --sender "$(cast wallet address --account fuji)" \
  --broadcast
```

Foundry prompts for the keystore password. `--sender` must be the keystore address so that address is the proxy admin.

## Demo

`DemoFuji` deploys two `SampleBank` copies behind `FirewallProxy`:

1. Zero rules.
2. `NO_REENTRANCY` enabled by the admin.

It then shows a normal deposit and withdrawal on both copies, and shows that the zero-rule copy allows the same reentrant test call that the protected copy rejects.

```
forge script contracts/script/DemoFuji.s.sol:DemoFuji \
  --rpc-url "$FUJI_RPC_URL" \
  --account fuji \
  --sender "$(cast wallet address --account fuji)" \
  --broadcast
```

The script prints `protectedActor` and `protectedAttackGasLimit` (`1000000`). Send the protected reentrant call as its own transaction with that manual gas limit. Gas estimation cannot price a reverting call, and the reverted transaction then appears on the Fuji explorer:

```
cast send "$PROTECTED_ACTOR" "attack()" \
  --rpc-url "$FUJI_RPC_URL" \
  --account fuji \
  --gas-limit 1000000
```

Replace `$PROTECTED_ACTOR` with the printed `protectedActor` address. Explorer: `https://testnet.snowtrace.io`.

The protected call reverts with `FirewallBlocked(0)`.

## Amounts

The demo uses `0.05` AVAX honest deposits, `0.01` AVAX normal deposits, and `0.01` AVAX actor deposits, plus gas. Fund the keystore address with Fuji AVAX before broadcasting.
