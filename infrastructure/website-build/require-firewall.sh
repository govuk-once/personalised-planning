#!/usr/bin/env bash

set -uo pipefail

REGION="${1:?Usage: require-firewall.sh <region>}"
STATUS=""

firewall_status() {
  (cd / && aws amplify get-app --app-id "$AWS_APP_ID" --region "$REGION" \
    --query app.wafConfiguration.wafStatus --output text)
}

for attempt in $(seq 90); do
  STATUS=$(firewall_status)

  if [ "$STATUS" = ASSOCIATION_SUCCESS ]; then
    exit 0
  fi

  sleep 10
done

echo "No firewall on this app ($STATUS), so it is not built" >&2
exit 1
