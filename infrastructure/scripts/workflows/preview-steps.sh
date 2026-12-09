# shellcheck shell=bash

previews_branch() {
  aws cloudformation describe-stacks --stack-name "$PREVIEWS_STACK" --region "$APP_REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='WebsiteBranch'].OutputValue | [0]" --output text
}

require_previews() {
  local builds

  if ! builds=$(previews_branch 2>&1); then
    fail "There's no $PREVIEWS_STACK to share: $builds"
  fi

  if [[ "$builds" = "$BRANCH" ]]; then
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

  for _ in $(seq 60); do
    status=$(address_status "$app")

    case "$status" in
      AVAILABLE) return ;;
      FAILED) fail "Amplify couldn't set up the preview's address" ;;
    esac

    sleep 10
  done

  fail "The preview's address wasn't ready after 10 minutes"
}

require_preview() {
  if is_made && [[ "$(stack_output Preview)" = None ]]; then
    fail "$STACK is a whole copy, not a preview, so it is left alone"
  fi
}

deploy_preview() {
  load_names preview "$1" || exit 1
  require_previews
  require_own_or_new
  require_preview
  cdk_quietly deploy --all -c name="$NAME" -c branch="$BRANCH" -c preview="$2" \
    --require-approval never
  wait_for_website
  wait_for_address
  echo "Ready in $(took). New: $(new_parts "$2"). From $PREVIEWS_STACK: $(shared_parts "$2")."
}

has_preview() {
  load_names preview "$1" || return 1
  read_stack
  [[ -n "$STATUS" ]]
}

remove_preview() {
  if ! is_own; then
    refuse_others
  fi

  require_preview
  cdk_quietly destroy --all -c name="$NAME" -c branch="$BRANCH" -c preview=frontend --force
  echo "Deleted $STACK"
}
