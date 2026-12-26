#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"
. "$HERE/deploy.sh"

CLONE="${1:-}"

if [[ -z "$CLONE" ]] && [[ -n "${GITHUB_EVENT_PATH:-}" ]]; then
  CLONE=$(jq -r '.inputs.clone // empty' "$GITHUB_EVENT_PATH")
fi

load_names clone "${CLONE:?Usage: clone-deploy.sh <clone name>}" || exit 1
read_stack

if ! is_made; then
  fail "There's no $STACK to update: make a new clone from scratch"
fi

deploy_and_build
