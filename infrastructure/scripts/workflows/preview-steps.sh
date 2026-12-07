# shellcheck shell=bash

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

deploy_preview() {
  load_names preview "$1" || exit 1
  require_previews
  require_own_or_new
  cdk_quietly deploy --all -c name="$NAME" -c branch="$BRANCH" -c preview="$2" \
    --require-approval never
  wait_for_website
  wait_for_address
  OUTCOME=ready
  echo "Ready in $(took). New: $(new_parts "$2"). From $PREVIEWS_STACK: $(shared_parts "$2")."
}

remove_preview() {
  if ! load_names preview "$1"; then
    OUTCOME=absent
    return
  fi

  read_stack

  if [ -z "$STATUS" ]; then
    echo "$BRANCH has no preview"
    OUTCOME=absent
    return
  fi

  if ! is_own; then
    refuse_others
  fi

  cdk_quietly destroy --all -c name="$NAME" -c branch="$BRANCH" -c preview=frontend --force
  OUTCOME=deleted
  echo "Deleted $STACK"
}
