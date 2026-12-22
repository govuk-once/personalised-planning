#!/usr/bin/env bash
# Create or update one experiment arm's graph Lambda, sg-exp-<arm>.
#
#   scripts/experiments/deploy_arm.sh <arm> --variant <list> [--blocked]
#       [--allowed-hosts <hosts>] [--run-id <id> | --no-cache] [--role-arn <arn>]
#
# Builds the graph server once, then creates the Lambda if it doesn't exist or
# updates its code and settings in place if it does. The Lambda's environment is
# replaced with exactly this arm's settings, so a setting left out is removed.
# Prints the Lambda ARN on stdout; everything else goes to stderr.
#
# Web arms (any variant with "web" in it) need --run-id, so every plan in a run
# sees the same cached pages. Set a fresh one before each run. --no-cache turns
# the cache off, for trying an arm out only.
#
# Creating a Lambda needs the execution role: --role-arn, or $SG_EXP_LAMBDA_ROLE_ARN.
# Reuse the production graph Lambda's role (see README.md, "Before the first arm").
set -euo pipefail
source "$(dirname "$0")/common.sh"

usage() { sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

[[ $# -ge 1 && "$1" != -* ]] || usage 2
ARM="$1"; shift
VARIANT="" BLOCKED=false HOSTS="" RUN_ID="" NO_CACHE=false
ROLE_ARN="${SG_EXP_LAMBDA_ROLE_ARN:-}"
RUNTIME="${SG_EXP_LAMBDA_RUNTIME:-nodejs22.x}"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --variant) VARIANT="$2"; shift 2 ;;
    --blocked) BLOCKED=true; shift ;;
    --allowed-hosts) HOSTS="$2"; shift 2 ;;
    --run-id) RUN_ID="$2"; shift 2 ;;
    --no-cache) NO_CACHE=true; shift ;;
    --role-arn) ROLE_ARN="$2"; shift 2 ;;
    -h|--help) usage ;;
    *) die "unknown option $1 (see --help)" ;;
  esac
done

check_arm_name "$ARM"
[[ -n "$VARIANT" ]] || die "--variant is required (e.g. baseline, or web-only)"
need aws npm zip python3
if [[ "$VARIANT" == *web* ]]; then
  if [[ -z "$RUN_ID" && "$NO_CACHE" == false ]]; then
    die "web arm: pass --run-id <id> (a fresh one per run), or --no-cache to try it out"
  fi
elif [[ -n "$RUN_ID" ]]; then
  die "--run-id is for web arms only; variant $VARIANT has no web tools"
fi
[[ -z "$RUN_ID" || "$RUN_ID" =~ ^[A-Za-z0-9._-]+$ ]] || die "--run-id: letters, digits, . _ - only"

NAME="$(lambda_name "$ARM")"

# The arm's settings, as the Lambda environment (JSON, because values contain commas).
ENVIRONMENT="$(
  VARIANT="$VARIANT" BLOCKED="$BLOCKED" HOSTS="$HOSTS" RUN_ID="$RUN_ID" TABLE="$WEB_CACHE_TABLE" \
  python3 -c '
import json, os
v = {"GRAPH_VARIANT": os.environ["VARIANT"], "GRAPH_BLOCK_STEP_BY_STEP": os.environ["BLOCKED"]}
if os.environ["HOSTS"]:
    v["WEB_ALLOWED_HOSTS"] = os.environ["HOSTS"]
if os.environ["RUN_ID"]:
    v["WEB_CACHE_TABLE"] = os.environ["TABLE"]
    v["WEB_CACHE_RUN_ID"] = os.environ["RUN_ID"]
print(json.dumps({"Variables": v}))
'
)"

note "building the graph server"
(cd "$GRAPH_SERVER_DIR" && rm -f function.zip && npm run --silent package >/dev/null)
ZIP="$GRAPH_SERVER_DIR/function.zip"
[[ -s "$ZIP" ]] || die "npm run package did not produce $ZIP"

if lambda_exists "$NAME"; then
  note "updating $NAME"
  aws lambda update-function-code --function-name "$NAME" --zip-file "fileb://$ZIP" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$NAME"
  aws lambda update-function-configuration --function-name "$NAME" \
    --environment "$ENVIRONMENT" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$NAME"
else
  [[ -n "$ROLE_ARN" ]] || die "$NAME doesn't exist yet: pass --role-arn or set SG_EXP_LAMBDA_ROLE_ARN"
  note "creating $NAME"
  aws lambda create-function --function-name "$NAME" \
    --runtime "$RUNTIME" --handler dist/lambda-handler.handler \
    --role "$ROLE_ARN" --zip-file "fileb://$ZIP" \
    --memory-size 512 --timeout 120 \
    --environment "$ENVIRONMENT" \
    --tags "experiment=service-graph,arm=$ARM" >/dev/null
  aws lambda wait function-active-v2 --function-name "$NAME"
fi

# Create the log group here rather than leave it to the Lambda, and keep logs 30 days.
LOG_GROUP="/aws/lambda/$NAME"
aws logs create-log-group --log-group-name "$LOG_GROUP" --tags experiment=service-graph 2>/dev/null || true
aws logs put-retention-policy --log-group-name "$LOG_GROUP" --retention-in-days 30

note "settings: $(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["Variables"])' "$ENVIRONMENT")"
aws lambda get-function-configuration --function-name "$NAME" --query FunctionArn --output text
