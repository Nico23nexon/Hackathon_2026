# FIREWALL — agent instructions

## Product (do not implement until assigned)

A developer submits their own Solidity contract. Owner A in `tester/` runs both Grok agents: a property writer (example: "a user never receives more than they deposited") and a rule picker. Owner D in `defender/` runs Foundry fuzzing in a local sandbox, then the proof loop: every property must hold AND normal use must still work, max 4 tries. The protected contract is deployed to Avalanche Fuji, chain id 43113.

This is a defensive security tool. Do not build an attacker, exploits, or any attack path. Regression tests in `contracts/` may use a reentrant test actor against our own sample banks. Without it we cannot prove that NO_REENTRANCY works.

## Stack

Solidity 0.8.28 and Foundry. TypeScript strict, Node 22, pnpm workspaces, viem, zod, Hono. Vite + React. Native AVAX only. No database, no login, no ERC-20.

Run TypeScript with `tsx`. Plain Node cannot resolve our `.js` imports. `tester/` and `defender/` list `tsx` and `@types/node` as dev dependencies.

LLM: xAI API. Env names: `XAI_API_KEY` and `XAI_MODEL` only. Current docs: https://docs.x.ai. Inference base URL `https://api.grok.com`. Primary text API: `POST /v1/responses`. Auth: `Authorization: Bearer` with the API key. Check the docs before wiring calls. Do not call the API unless a later task asks for it.

## Folders and owners

- `contracts/` owner B: firewall, rules, sample banks, deploy
- `tester/` owner A: both Grok agents (property writer and rule picker)
- `defender/` owner D: Foundry runner, proof loop, `server/` (HTTP + SSE)
- `web/` owner C: live screen, Olostep security reports
- `shared/` all: zod schemas and types. Tell the team before changing them.

Edit only your own folder. If you need a change elsewhere, ask its owner.

## Firewall design (record only; not implemented yet)

FirewallProxy forwards by delegatecall and checks rules before and after each call. EIP-1967 slots for implementation and admin. ERC-7201 namespace for firewall state. Balance before the call = address(this).balance - msg.value. A violated rule reverts with FirewallBlocked(uint8 ruleType). Only the admin changes rules. Protected contracts use initialize(), not a constructor.

Rules: NO_REENTRANCY, MAX_OUTFLOW_PER_TX, MAX_OUTFLOW_PER_WINDOW, CALLER_OUTFLOW_LIMIT (a caller never gets out more than they put in), RESTRICTED_FUNCTION (`selector`: 0x plus 8 hex chars; `allowed`: non-empty list of addresses).

The LLM returns rule JSON only, never firewall Solidity.

## Test rules

Foundry decides whether a property holds, never the LLM.
Tests run only on the submitted contract, locally: ffi = false, no fs_permissions, no RPC, no secrets, 60 s timeout.
Never test third-party contracts or any mainnet.

## Git and hygiene

Branches: name/topic. Rebase on main before merging. Never force-push main.
Never commit keys. Label mock data MOCK in code and on screen.
Stop after two failed attempts and report what you tried.
Finish with: what changed, which command you ran, its result, what is still open.

## Timeline

- 14:00 core works by hand
- 15:30 AI loop
- 16:30 feature freeze
- 17:00 video
- 17:30 submit
