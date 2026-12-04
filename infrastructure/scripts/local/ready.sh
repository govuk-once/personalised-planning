#!/usr/bin/env bash

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"

load_settings

WEBSITE="http://localhost:$WEBSITE_PORT"
API="http://localhost:$API_PORT"
WORKER="http://localhost:$WORKER_PORT"
GATEWAY="http://localhost:$GATEWAY_PORT$MCP_PATH"
PLANNER="http://localhost:$PLANNER_PORT"
CONVERSATION="http://localhost:$CONVERSATION_PORT"

answers() {
  curl -s -o /dev/null --max-time 2 "$1"
}

healthy() {
  curl -sf -o /dev/null --max-time 2 "$1"
}

waiting() {
  answers "$WEBSITE" || echo website
  answers "$API" || echo "Api Lambda"
  answers "$WORKER" || echo "Worker Lambda"
  answers "$GATEWAY" || echo "gateway stand-in"
  healthy "$PLANNER/ping" || echo "planner agent"
  healthy "$CONVERSATION/ping" || echo "conversation agent"
}

for attempt in $(seq 150); do
  MISSING=$(waiting)

  if [ -z "$MISSING" ]; then
    break
  fi

  sleep 2
done

if [ -n "$MISSING" ]; then
  echo "Not answering after five minutes: ${MISSING//$'\n'/, }" >&2
  exit 1
fi

API_FUNCTION=$(jq -r .api "$LOCAL_RUN_FILE")
WORKER_FUNCTION=$(jq -r .worker "$LOCAL_RUN_FILE")
TABLE=$(jq -r .table.TableName "$LOCAL_RUN_FILE")

printf '\n\033[1;32mThe local clone is running. Open %s\033[0m\n\n' "$WEBSITE"
printf '  %-20s %s\n' \
  "Website" "$WEBSITE (no password locally)" \
  "Api Lambda" "$API/2015-03-31/functions/$API_FUNCTION/invocations" \
  "Worker Lambda" "$WORKER/2015-03-31/functions/$WORKER_FUNCTION/invocations" \
  "DynamoDB Local" "http://localhost:$DYNAMODB_PORT (table $TABLE)" \
  "Gateway stand-in" "$GATEWAY" \
  "Conversation agent" "$CONVERSATION/invocations" \
  "Planner agent" "$PLANNER/invocations"
printf '\nCtrl+C stops everything.\n'
