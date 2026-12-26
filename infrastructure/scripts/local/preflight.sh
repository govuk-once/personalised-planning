#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"

REPOSITORY="$(dirname "$INFRASTRUCTURE")"

fail() {
  printf '\033[31m%s\033[0m\n' "$1" >&2
  exit 1
}

installed() {
  local dir

  for dir in "$@"; do
    if [[ ! -d "$dir/node_modules" ]]; then
      return 1
    fi
  done
}

if ! docker info > /dev/null 2>&1; then
  fail "Docker isn't running: start Docker Desktop."
fi

if ! command -v sam > /dev/null; then
  fail "AWS SAM CLI is missing: brew install aws-sam-cli"
fi

SAM_NEEDED=1.173.0
SAM_VERSION=$(sam --version | awk '{ print $NF }')
SAM_OLDER=$(printf '%s\n%s\n' "$SAM_NEEDED" "$SAM_VERSION" | sort -V | head -1)

if [[ "$SAM_OLDER" != "$SAM_NEEDED" ]]; then
  fail "SAM CLI $SAM_VERSION can't run Node.js 26 Lambdas: brew upgrade aws-sam-cli"
fi

if ! installed "$INFRASTRUCTURE" "$REPOSITORY/backend" "$REPOSITORY/mcp-servers/service-graph" "$REPOSITORY/frontend"; then
  fail "Run make local-setup first"
fi

load_settings

for port in "${LOCAL_PORTS[@]}"; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN > /dev/null 2>&1; then
    fail "Port $port is in use. Stop what runs there first. For an earlier make local: docker compose -p pp-local down"
  fi
done

if ! aws sts get-caller-identity > /dev/null 2>&1; then
  fail "No AWS credentials: make local loads them"
fi

if [[ -z "${AWS_ACCESS_KEY_ID:-}" ]] || [[ -z "${AWS_SECRET_ACCESS_KEY:-}" ]]; then
  fail "The agents need credentials in this terminal's variables: make local sets them"
fi
