#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/preview-parts.sh"

ACTION="${1:?Usage: preview-comment.sh deploy|delete <outcome>}"
OUTCOME="${2:?Usage: preview-comment.sh deploy|delete <outcome>}"
MARKER="<!-- pp-preview -->"
COMMENTS="repos/$GITHUB_REPOSITORY/issues/$PR/comments"
BOT="github-actions[bot]"
LOG="[the run's log]($RUN_URL)"

deployed() {
  local took="$((SECONDS_TAKEN / 60)) min $((SECONDS_TAKEN % 60)) s"

  cat << EOF
$MARKER
Preview \`$NAME\` is ready, on the GDS VPN: its name is the start of its address, and its
password is \`previews\`'s.

- New, from this branch: $(new_parts "$KIND").
- Shared with \`previews\`: $(shared_parts "$KIND").

<details><summary>About it</summary>

- Label: \`deploy-$KIND\`
- Branch: \`$BRANCH\`
- Commit: \`${COMMIT:0:7}\`
- Deploy and website build: $took
- Stack: \`$STACK\`
- Swapping the label changes what it holds. It is deleted when the label comes off or this
  pull request closes.

</details>
EOF
}

message() {
  case "$ACTION/$OUTCOME" in
    deploy/success) deployed ;;
    deploy/*) printf '%s\nThe preview failed to deploy: %s says why.\n' "$MARKER" "$LOG" ;;
    delete/success) printf '%s\nPreview `%s` was deleted.\n' "$MARKER" "$NAME" ;;
    delete/*) printf '%s\nThe preview could not be deleted: %s says why.\n' "$MARKER" "$LOG" ;;
  esac
}

own_comment() {
  local ids

  ids=$(gh api "$COMMENTS" --paginate --jq ".[] | select(.user.login == \"$BOT\") |
    select(.body | startswith(\"$MARKER\")) | .id")

  echo "${ids%%$'\n'*}"
}

BODY=$(message)
ID=$(own_comment)

if [ -n "$ID" ]; then
  gh api --method PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$ID" -f body="$BODY" > /dev/null
else
  gh api --method POST "$COMMENTS" -f body="$BODY" > /dev/null
fi
