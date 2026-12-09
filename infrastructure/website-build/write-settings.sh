#!/usr/bin/env bash

set -euo pipefail

require_setting() {
  if [[ -z "$2" ]]; then
    echo "$1 is not set on this branch" >&2
    exit 1
  fi
}

require_setting BACKEND_FUNCTION_NAME "${BACKEND_FUNCTION_NAME:-}"
require_setting BACKEND_REGION "${BACKEND_REGION:-}"
require_setting SOURCE_MAPS_BUCKET "${SOURCE_MAPS_BUCKET:-}"

RELEASE=$(git rev-parse HEAD)

{
  printf 'BACKEND_FUNCTION_NAME=%s\n' "$BACKEND_FUNCTION_NAME"
  printf 'BACKEND_REGION=%s\n' "$BACKEND_REGION"
  printf 'MOCK_MODE=%s\n' "${MOCK_MODE:-false}"
  printf 'NEXT_PUBLIC_RUM_RELEASE_ID=%s\n' "$RELEASE"
} > .env.production
