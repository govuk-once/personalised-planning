.PHONY: local local-setup

local-setup:
	npm ci --prefix infrastructure --no-audit --no-fund
	npm run --prefix infrastructure install-sources
	npm run --prefix infrastructure install-website

local:
	@test -n "$(AWS_PROFILE)" || { echo "Set your gds-cli role first: export AWS_PROFILE=<role>"; exit 1; }
	@creds=$$(gds-cli aws "$(AWS_PROFILE)" -r eu-west-2 -e) || exit 1; \
	eval "$$creds"; \
	exec infrastructure/scripts/run-locally.sh
