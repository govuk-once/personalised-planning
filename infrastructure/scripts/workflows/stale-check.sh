#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"

"$BIN/tsx" --tsconfig "$INFRASTRUCTURE/tsconfig.json" \
  "$INFRASTRUCTURE/scripts/src/stale-copies.ts"
