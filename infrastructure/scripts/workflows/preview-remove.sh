#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"

if ! load_names preview "${1:?Usage: preview-remove.sh <branch>}"; then
  echo "So it has no preview to delete"
  exit 0
fi

read_stack

if [ -z "$STATUS" ]; then
  echo "$BRANCH has no preview to delete"
  exit 0
fi

if ! is_own; then
  refuse_others
fi

cdk_quietly destroy --all -c name="$NAME" -c branch="$BRANCH" -c preview=frontend --force
output deleted yes
echo "Deleted $STACK, the preview of $BRANCH"
