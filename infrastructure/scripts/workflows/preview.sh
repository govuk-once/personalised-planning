#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"
. "$HERE/deploy.sh"
. "$HERE/preview-parts.sh"
. "$HERE/preview-steps.sh"

event() {
  jq -r "$1" "$GITHUB_EVENT_PATH"
}

has_label() {
  jq -e --arg label "$1" '.pull_request.labels | map(.name) | index($label)' \
    "$GITHUB_EVENT_PATH" > /dev/null
}

wanted() {
  if [[ "$(event .pull_request.state)" = closed ]]; then
    echo none
  elif has_label deploy-everything; then
    echo everything
  elif has_label deploy-frontend; then
    echo frontend
  else
    echo none
  fi
}

finish() {
  summarise "$OUTCOME" "$NAME" "$KIND" "$COMMIT"
}

PR_BRANCH=$(event .pull_request.head.ref)
COMMIT=$(event .pull_request.head.sha)
KIND=$(wanted)
NAME=""
OUTCOME=failed

trap finish EXIT
echo "Branch: $PR_BRANCH"
echo "Preview: $KIND"

if [[ "$KIND" != none ]]; then
  deploy_preview "$PR_BRANCH" "$KIND"
  OUTCOME=ready
elif has_preview "$PR_BRANCH"; then
  remove_preview
  OUTCOME=deleted
else
  echo "No preview to delete"
  OUTCOME=absent
fi
