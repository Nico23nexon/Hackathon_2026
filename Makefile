export PATH := $(HOME)/.foundry/bin:$(PATH)

.PHONY: check

check:
	forge build
	forge test
	pnpm typecheck
	pnpm --filter @firewall/tester validate-examples
