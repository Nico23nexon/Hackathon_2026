![Drainproof, the AI firewall for smart contracts. Without it the bank is drained, with it the attack is blocked.](docs/banner.png)

# Drainproof

**The AI firewall for smart contracts.** Same code. Same attack. One has a firewall.

Drainproof finds bugs in smart contracts, proves them, and blocks the attack. It is a defensive tool for developers who check their own contracts before and after they ship.

[**Website**](https://nyszyedel.github.io/drainproof/) · [Watch the one minute demo](site/assets/demo.mp4) · [Drained on Fuji](https://testnet.snowtrace.io/tx/0x35ab31f193020e1006acb9874028106cd984fb98ce426692aa52ac6dd25b67ca) · [Blocked on Fuji](https://testnet.snowtrace.io/tx/0x1df4dbe06597b04deecaeff4e209dcdd454448ac74bdcfa84afb6d99f8394fbb)

Built at the Grok Build Hackathon Vienna on 18 December 2026.

## How it works

1. **Read.** Grok reads the contract and writes Foundry safety tests.
2. **Prove the bug.** Foundry runs the tests. A bug only counts when a test fails.
3. **Pick a rule.** Grok picks from a fixed catalog of five firewall rules.
4. **Prove the fix.** The same test must pass behind the firewall, and normal use must still work.
5. **Live attack.** Two identical banks on Avalanche Fuji get the same attack. The one without rules is drained, the protected one blocks it.

The AI never grades itself. Foundry decides.

![Four steps: read, prove the bug, pick a rule, attack both banks. Below, how the firewall stops a reentrancy attack.](docs/how-it-works.png)

| Rule | What it stops |
| --- | --- |
| `NO_REENTRANCY` | A second call before the first one is finished |
| `MAX_OUTFLOW_PER_TX` | Too much AVAX leaving in one transaction |
| `MAX_OUTFLOW_PER_WINDOW` | Too much AVAX leaving in a time window |
| `CALLER_OUTFLOW_LIMIT` | A caller taking out more than they put in |
| `RESTRICTED_FUNCTION` | Calls to a function from addresses that are not allowed |

## Results

Measured on our own 12 test contracts with Grok 4.7:

| | |
| --- | --- |
| Bugs found | 8 of 8 |
| Fully protected by a rule | 2 of 8 |
| No rule fits, fix the code | 3 of 8 |
| False alarms on safe contracts | 0 of 4 |

Full report: [tester/eval/results/latest.md](tester/eval/results/latest.md). Results can differ between runs, because the model does not always write the same test.

## Honest limits

- Testnet prototype, not audited.
- Only for new or upgradeable contracts that use `initialize()` instead of a constructor.
- It does not stop every attack. If no rule fits, the code has to be fixed.
- On Fuji the reentrancy rule is preset. The AI picks and proves it in each run, but does not activate it on-chain.

## Run it

You need Node 22, pnpm and [Foundry](https://getfoundry.sh).

```
git clone --recurse-submodules https://github.com/Nico23nexon/Hackathon_2026.git
cd Hackathon_2026
pnpm install
make check
```

Copy `.env.example` to `.env` and set `XAI_API_KEY` and `XAI_MODEL`. Then start the server and the live screen in two terminals:

```
pnpm --filter @firewall/defender run server
pnpm --filter @firewall/web dev
```

Open http://localhost:5173. "Test your own contract" works with the API key alone. The Fuji attack also needs a funded test wallet, see [contracts/DEPLOY.md](contracts/DEPLOY.md). Use test wallets only.

## Folders

Packages and contracts still use the first name of the project, "firewall".

| Folder | Content |
| --- | --- |
| `contracts/` | `FirewallProxy`, the sample bank and the Fuji deployment |
| `tester/` | Grok agents that write tests and pick rules, plus the evaluation |
| `defender/` | Foundry sandbox, proof loop, live demo and server |
| `web/` | Live screen |
| `site/`, `deck/` | Product page and pitch deck |
| `shared/` | Schemas used by all parts |

How we used Grok Build and other tools: [docs/GROK_BUILD_LOG.md](docs/GROK_BUILD_LOG.md)
