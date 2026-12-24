#!/usr/bin/env bash
# Call one tool on an arm's Lambda directly, the way its gateway would.
#
#   scripts/experiments/invoke_tool.sh <arm> <tool> [<arguments JSON>]
#
# e.g.  invoke_tool.sh baseline list_life_events
#       invoke_tool.sh baseline-web search_govuk '{"query":"provisional driving licence"}'
#
# Prints the tool's result, then the Lambda's startup log line (graph version,
# variant and blocking flag) from its most recent log stream.
set -euo pipefail
source "$(dirname "$0")/common.sh"

[[ $# -ge 2 ]] || { sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
NO_ARGS="{}"
ARM="$1" TOOL="$2" ARGS="${3:-$NO_ARGS}"
check_arm_name "$ARM"
NAME="$(lambda_name "$ARM")"
need aws python3
OUT="$(mktemp "${TMPDIR:-/tmp}/sg-invoke.XXXXXX")"

aws lambda invoke --function-name "$NAME" \
  --client-context "$(tool_context "$TOOL")" \
  --cli-binary-format raw-in-base64-out --payload "$ARGS" "$OUT" >/dev/null
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(json.dumps(d, indent=2)[:3000])' "$OUT"
rm -f "$OUT"

sleep 5  # CloudWatch takes a few seconds
STREAM="$(aws logs describe-log-streams --log-group-name "/aws/lambda/$NAME" \
  --order-by LastEventTime --descending --limit 1 --query 'logStreams[0].logStreamName' --output text)"
aws logs filter-log-events --log-group-name "/aws/lambda/$NAME" --log-stream-names "$STREAM" \
  --filter-pattern '"Graph server started"' --query 'events[-1].message' --output text
