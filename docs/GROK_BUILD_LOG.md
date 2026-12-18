# Grok Build log

- 2026-12-18: Inspected Nico23nexon/Hackathon_2026; main contained only the initial README.
- 2026-12-18: Installed Foundry v1.11.0 so forge build and forge test can run.
- 2026-12-18: Checked current xAI docs at https://docs.x.ai before writing LLM notes in AGENTS.md.
- 2026-12-18: Created the FIREWALL shared foundation only: folders, packages, foundry.toml, shared schemas, AGENTS.md, Makefile. No proxy, rules, agents, server, or UI.
- 2026-12-18: First `make check` failed because shared example validation could not resolve `.js` imports under Node strip-types; removed that runner so typecheck is `tsc --noEmit`.
- 2026-12-18: Re-ran `make check`; forge build, forge test, and typecheck passed.
- 2026-12-18: Applied pre-merge foundation fixes: rule/run-event/finding schemas, tsx example validation in `make check`, owner notes, and README clone steps. No product features.
- 2026-12-18: Restored required RESTRICTED_FUNCTION.selector and added optional RunEvent.target. Updated matching example JSON.
- 2026-12-18 ~15:00: Owner A — ReentrantCaller + normal-* findings + prove() eval (found 7/8, really protected 4/8, W5 cannot protect). PR: https://github.com/Nico23nexon/Hackathon_2026/pull/15
- 2026-12-18 15:51: Owner A — evaluation with grok-4.7: 8/8 bugs found, 2/8 protected by a rule, 3/8 no fitting rule, 0/4 false alarms. Report: tester/eval/results/latest.md
- 2026-12-18 16:24: Recorded a full run on Avalanche Fuji: the unprotected bank was drained, the protected bank blocked the same attack.
- 2026-12-18 ~16:30: Subagents built 63 benchmark contracts on branch `b/bench`. The pipeline was not run on them, so we report no result for them.

## Other AI tools

- Cursor agents wrote part of the code, see the co-authors in the commits.
- Claude helped with the idea, prompts, pull request reviews, the demo video cut, this README, and the last changes to the live screen (Safari layout, colors, light mode, "How it works").
