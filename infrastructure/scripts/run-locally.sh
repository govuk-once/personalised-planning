#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/local/common.sh"

COMPOSE=(docker compose -f "$INFRASTRUCTURE/local/compose.yaml")

fail() {
  printf '\033[31m%s\033[0m\n' "$1" >&2
  exit 1
}

step() {
  printf '\n\033[1;35m%s\033[0m\n' "$1"
}

create_table() {
  local table answer

  table=$(jq -c .table "$LOCAL_RUN_FILE")

  for _ in $(seq 60); do
    if answer=$(AWS_ACCESS_KEY_ID=local AWS_SECRET_ACCESS_KEY=local aws dynamodb create-table \
      --endpoint-url "http://localhost:$DYNAMODB_PORT" --region "$APP_REGION" \
      --cli-input-json "$table" 2>&1); then
      return
    fi

    sleep 1
  done

  fail "DynamoDB Local didn't take the jobs table: $answer"
}

stop() {
  local id

  "${COMPOSE[@]}" down > /dev/null 2>&1 || true

  for id in $(jq -r '.lambdaIds[]' "$LOCAL_RUN_FILE" 2> /dev/null); do
    docker ps -aq --filter "label=sam.cli.function.name=$id" |
      xargs docker rm -f > /dev/null 2>&1 || true
  done
}

step "1/3  Preparing the service to run on this computer"
"$HERE/local/preflight.sh"
load_settings
npm run --prefix "$INFRASTRUCTURE" --silent local:prepare

export AGENT_DIR PLANNER_DOCKERFILE CONVERSATION_DOCKERFILE LOCAL_OUT
export DYNAMODB_PORT PLANNER_PORT CONVERSATION_PORT

step "2/3  Building and starting the agents and DynamoDB Local (a few minutes the first time)"
trap stop EXIT
"${COMPOSE[@]}" up --build --detach --quiet-pull
create_table

step "3/3  Starting the Lambdas, the gateway and the website (ready in about a minute)"

LOCAL="'$HERE/local'"

"$INFRASTRUCTURE/node_modules/.bin/concurrently" \
  --kill-others-on-fail --names "site,api,worker,gateway,agents,ready" \
  --prefix-colors "cyan,green,yellow,magenta,blue,white" \
  "$LOCAL/website.sh" \
  "$LOCAL/lambdas.sh api $API_PORT" \
  "$LOCAL/lambdas.sh worker $WORKER_PORT" \
  "npm run --prefix '$INFRASTRUCTURE' --silent local:gateway" \
  "docker compose -f '$INFRASTRUCTURE/local/compose.yaml' up --no-build --abort-on-container-exit planner conversation" \
  "$LOCAL/ready.sh"
