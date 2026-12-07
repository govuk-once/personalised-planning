#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"
. "$HERE/deploy.sh"
. "$HERE/preview-parts.sh"

USAGE="Usage: preview-deploy.sh <branch> frontend|everything"
KIND="${2:?$USAGE}"

load_names preview "${1:?$USAGE}" || exit 1
output kind "$KIND"

previews_branch() {
  aws cloudformation describe-stacks --stack-name "$PREVIEWS_STACK" --region "$APP_REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='WebsiteBranch'].OutputValue | [0]" --output text
}

require_previews() {
  local builds

  if [ -f "$INFRASTRUCTURE/../amplify.yml" ]; then
    fail "$BRANCH still has amplify.yml, which would replace the build: merge main into it"
  fi

  if ! builds=$(previews_branch 2>&1); then
    fail "There's no $PREVIEWS_STACK to share: $builds"
  fi

  if [ "$builds" = "$BRANCH" ]; then
    fail "$PREVIEWS_STACK builds $BRANCH itself, so it can't have a preview"
  fi
}

address_status() {
  aws amplify get-domain-association --app-id "$1" --domain-name "$DOMAIN" \
    --region "$APP_REGION" --query domainAssociation.domainStatus --output text
}

wait_for_address() {
  local app status

  app=$(stack_output AmplifyAppId)

  for attempt in $(seq 60); do
    status=$(address_status "$app")

    case "$status" in
      AVAILABLE) return ;;
      FAILED) fail "Amplify couldn't set up the preview's address" ;;
    esac

    sleep 10
  done

  fail "The preview's address wasn't ready after 10 minutes"
}

require_previews
require_own_or_new
cdk_quietly deploy --all -c name="$NAME" -c branch="$BRANCH" -c preview="$KIND" \
  --require-approval never
wait_for_website
wait_for_address
output seconds "$SECONDS"
echo "Deployed $STACK, a $KIND preview of $BRANCH, in $SECONDS seconds"
echo "New: $(new_parts "$KIND")"
echo "Shared with $PREVIEWS_STACK: $(shared_parts "$KIND")"
