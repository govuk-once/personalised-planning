#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"
. "$HERE/deploy.sh"

load_names clone "${1:?Usage: clone-deploy.sh <clone name>}" || exit 1
read_stack

if ! is_made; then
  fail "There's no $STACK to update: make a new clone from scratch"
fi

deploy_and_build
