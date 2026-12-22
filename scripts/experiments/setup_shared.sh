#!/usr/bin/env bash
# One-off setup shared by every arm: the web cache table, and the role policy.
#
#   scripts/experiments/setup_shared.sh --role-name <lambda execution role name>
#
# Creates the sg-exp-web-cache DynamoDB table (on demand; partition key run_id,
# sort key request; TTL on expires_at) if it doesn't exist, and adds two inline
# policies to the role: sg-exp-web-cache, to get and put items in that table, and
# sg-exp-logs, to write to the arm Lambdas' log groups (/aws/lambda/sg-exp-*).
# The role is the production graph Lambda's, which can log only to its own group.
# Safe to run again.
set -euo pipefail
source "$(dirname "$0")/common.sh"

ROLE_NAME=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --role-name) ROLE_NAME="$2"; shift 2 ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown option $1" ;;
  esac
done
[[ -n "$ROLE_NAME" ]] || die "--role-name is required"
need aws

if aws dynamodb describe-table --table-name "$WEB_CACHE_TABLE" >/dev/null 2>&1; then
  note "$WEB_CACHE_TABLE already exists"
else
  note "creating $WEB_CACHE_TABLE"
  aws dynamodb create-table --table-name "$WEB_CACHE_TABLE" \
    --attribute-definitions AttributeName=run_id,AttributeType=S AttributeName=request,AttributeType=S \
    --key-schema AttributeName=run_id,KeyType=HASH AttributeName=request,KeyType=RANGE \
    --billing-mode PAY_PER_REQUEST \
    --tags Key=experiment,Value=service-graph >/dev/null
  aws dynamodb wait table-exists --table-name "$WEB_CACHE_TABLE"
fi

TTL="$(aws dynamodb describe-time-to-live --table-name "$WEB_CACHE_TABLE" \
  --query 'TimeToLiveDescription.TimeToLiveStatus' --output text)"
if [[ "$TTL" != "ENABLED" && "$TTL" != "ENABLING" ]]; then
  aws dynamodb update-time-to-live --table-name "$WEB_CACHE_TABLE" \
    --time-to-live-specification Enabled=true,AttributeName=expires_at >/dev/null
fi

TABLE_ARN="$(aws dynamodb describe-table --table-name "$WEB_CACHE_TABLE" --query Table.TableArn --output text)"
aws iam put-role-policy --role-name "$ROLE_NAME" --policy-name sg-exp-web-cache \
  --policy-document "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":[\"dynamodb:GetItem\",\"dynamodb:PutItem\"],\"Resource\":\"$TABLE_ARN\"}]}"
note "role $ROLE_NAME can get and put items in $TABLE_ARN"

ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
LOGS_ARN="arn:aws:logs:$AWS_REGION:$ACCOUNT:log-group:/aws/lambda/${ARM_PREFIX}*"
aws iam put-role-policy --role-name "$ROLE_NAME" --policy-name sg-exp-logs \
  --policy-document "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":[\"logs:CreateLogGroup\",\"logs:CreateLogStream\",\"logs:PutLogEvents\"],\"Resource\":[\"$LOGS_ARN\",\"$LOGS_ARN:*\"]}]}"
note "role $ROLE_NAME can write to the log groups $LOGS_ARN"
aws dynamodb describe-table --table-name "$WEB_CACHE_TABLE" \
  --query 'Table.{name:TableName,status:TableStatus,billing:BillingModeSummary.BillingMode,keys:KeySchema}'
