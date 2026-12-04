# shellcheck shell=bash

INFRASTRUCTURE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BIN="$INFRASTRUCTURE/node_modules/.bin"

fail() {
  echo "$1" >&2
  exit 1
}

output() {
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    echo "$1=$2" >> "$GITHUB_OUTPUT"
  fi
}

load_names() {
  local names

  names=$("$BIN/tsx" --tsconfig "$INFRASTRUCTURE/tsconfig.json" \
    "$INFRASTRUCTURE/scripts/src/workflow-names.ts" "$@") || return 1
  eval "$names"

  if [ -n "${GITHUB_ACTIONS:-}" ]; then
    echo "::add-mask::$DOMAIN"
  fi

  output name "$NAME"
  output stack "$STACK"
  output firewall_stack "$FIREWALL_STACK"
}

describe_stack() {
  aws cloudformation describe-stacks --stack-name "$STACK" \
    --region "$APP_REGION" --query "$1" --output text
}

stack_output() {
  describe_stack "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]"
}

read_stack() {
  local reply

  STATUS=""
  BUILDS=""

  if ! reply=$(describe_stack "Stacks[0].StackStatus" 2>&1); then
    case "$reply" in
      *"does not exist"*) return ;;
      *) fail "Couldn't look $STACK up: $reply" ;;
    esac
  fi

  STATUS="$reply"
  BUILDS=$(stack_output WebsiteBranch)
}

is_own() {
  [ "$STATUS" = ROLLBACK_COMPLETE ] || [ "$BUILDS" = "$BRANCH" ]
}

refuse_others() {
  fail "$STACK builds \"$BUILDS\", not $BRANCH, so it is left alone"
}

cdk_quietly() {
  local log

  log=$(mktemp)

  if ! (cd "$INFRASTRUCTURE" && "$BIN/cdk" "$@" > "$log" 2>&1); then
    tail -n 150 "$log"
    fail "cdk $1 failed: the lines above say why"
  fi
}
