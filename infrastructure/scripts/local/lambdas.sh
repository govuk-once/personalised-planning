#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"

WHICH="${1:?Usage: lambdas.sh api|worker <port>}"
PORT="${2:?Usage: lambdas.sh api|worker <port>}"

load_settings

TEMPLATE=$(jq -r .template "$LOCAL_RUN_FILE")
CURRENT_DOCKER=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
SOCKET="${DOCKER_HOST:-$CURRENT_DOCKER}"

sam_local() {
  env -i HOME="$HOME" PATH="$PATH" DOCKER_HOST="$SOCKET" FLASK_SKIP_DOTENV=1 \
    AWS_ACCESS_KEY_ID=local AWS_SECRET_ACCESS_KEY=local \
    sam local start-lambda --template "$TEMPLATE" --port "$PORT" --region "$APP_REGION" "$@"
}

if [[ "$WHICH" = api ]]; then
  sam_local --warm-containers EAGER
else
  sam_local
fi
