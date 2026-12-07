#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"

KIND=none

if [ "$ACTION" != closed ]; then
  if [ "$EVERYTHING" = true ]; then
    KIND=everything
  elif [ "$FRONTEND" = true ]; then
    KIND=frontend
  fi
fi

output kind "$KIND"
echo "Preview wanted: $KIND"
