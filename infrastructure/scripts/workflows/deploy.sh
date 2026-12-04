# shellcheck shell=bash

require_own_or_new() {
  read_stack

  if is_own; then
    return
  fi

  if [ -n "$STATUS" ]; then
    refuse_others
  fi

  if ! command -v getent > /dev/null; then
    fail "getent is missing, so the address can't be checked"
  fi

  if getent hosts "$DOMAIN" > /dev/null; then
    fail "Something else already answers at $NAME's address"
  fi
}

is_made() {
  [ -n "$STATUS" ] && [ "$STATUS" != ROLLBACK_COMPLETE ]
}

deploy_stacks() {
  local deploy=(deploy --all -c name="$NAME" -c branch="$BRANCH" --require-approval never)

  if is_made; then
    cdk_quietly "${deploy[@]}"
    return
  fi

  if [ -z "${AMPLIFY_GITHUB_TOKEN:-}" ] || [ -z "${SITE_PASSWORD:-}" ] || [ -z "${ALARM_EMAIL:-}" ]; then
    fail "Making $STACK needs AMPLIFY_GITHUB_TOKEN, SITE_PASSWORD and ALARM_EMAIL"
  fi

  cdk_quietly "${deploy[@]}" \
    --parameters "$STACK:GitHubToken=$AMPLIFY_GITHUB_TOKEN" \
    --parameters "$STACK:WebsitePassword=$SITE_PASSWORD" \
    --parameters "$STACK:AlarmEmail=$ALARM_EMAIL"
}

newest_build() {
  aws amplify list-jobs --app-id "$1" --branch-name "$BRANCH" \
    --region "$APP_REGION" --max-items 1 --output json |
    jq -r '.jobSummaries[0].status'
}

wait_for_website() {
  local app status

  app=$(stack_output AmplifyAppId)

  for attempt in $(seq 120); do
    status=$(newest_build "$app")

    case "$status" in
      SUCCEED)
        return
        ;;
      FAILED | CANCELLED)
        fail "The website's build ended $status: Amplify's console has its log"
        ;;
    esac

    sleep 15
  done

  fail "The website's build hadn't finished after half an hour"
}

deploy_and_build() {
  deploy_stacks
  wait_for_website
  output seconds "$SECONDS"
  echo "Deployed $STACK from $BRANCH and built its website"
}
