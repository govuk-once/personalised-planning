#!/usr/bin/env bash
# Remove one experiment arm: its planner runtime, its gateway and its Lambda.
#
#   scripts/experiments/teardown_arm.sh <arm> --runtime <runtime name> [--yes]
#
# e.g.  teardown_arm.sh baseline-web --runtime plannerBaselineWeb
#
# 1. `agentcore remove runtime`, which also removes the gateway bound to it
#    (sg-exp-<arm>), then `agentcore deploy` to delete them in AWS;
# 2. deletes the Lambda sg-exp-<arm> and its log group.
# Other arms, and the planner and conversation runtimes, are left as they are.
# Asks before deploying unless --yes. Remove the arm from data/experiments/arms.json
# yourself; its stored runs under data/experiments/ are kept.
set -euo pipefail
source "$(dirname "$0")/common.sh"

[[ $# -ge 1 && "$1" != -* ]] || { sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
ARM="$1"; shift
RUNTIME="" YES=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --runtime) RUNTIME="$2"; shift 2 ;;
    --yes) YES=true; shift ;;
    *) die "unknown option $1" ;;
  esac
done
check_arm_name "$ARM"
[[ -n "$RUNTIME" ]] || die "--runtime is required (the arm's planner runtime, e.g. plannerBaselineWeb)"
case "$RUNTIME" in planner|conversation) die "$RUNTIME is a production runtime, not an arm" ;; esac
need aws agentcore python3
NAME="$(lambda_name "$ARM")"
CONFIG="$REPO_ROOT/agentcore/agentcore.json"

BOUND="$(python3 -c '
import json, sys
d = json.load(open(sys.argv[1]))
print(next((g["name"] for g in d["agentCoreGateways"] if g.get("boundRuntime") == sys.argv[2]), ""))
' "$CONFIG" "$RUNTIME")"
[[ -z "$BOUND" || "$BOUND" == "$NAME" ]] \
  || die "$RUNTIME is bound to gateway $BOUND, not $NAME: check the arm name"

if [[ "$YES" == false ]]; then
  read -r -p "Remove runtime $RUNTIME, gateway $NAME and Lambda $NAME, and deploy? [y/N] " answer
  [[ "$answer" == [yY]* ]] || die "stopped"
fi

cd "$REPO_ROOT/agentcore"
if python3 -c 'import json,sys; sys.exit(0 if any(r["name"]==sys.argv[2] for r in json.load(open(sys.argv[1]))["runtimes"]) else 1)' "$CONFIG" "$RUNTIME"; then
  agentcore remove runtime --name "$RUNTIME"
else
  note "$RUNTIME is not in agentcore.json; skipping"
fi
agentcore build
agentcore deploy

if lambda_exists "$NAME"; then
  aws lambda delete-function --function-name "$NAME"
  note "deleted Lambda $NAME"
fi
aws logs delete-log-group --log-group-name "/aws/lambda/$NAME" 2>/dev/null && note "deleted log group /aws/lambda/$NAME" || true

note "check: nothing of $ARM is left"
aws lambda get-function --function-name "$NAME" >/dev/null 2>&1 && die "Lambda $NAME still exists"
aws bedrock-agentcore-control list-gateways --query "items[?name=='$NAME'].gatewayId" --output text | grep -q . \
  && die "gateway $NAME still exists"
aws bedrock-agentcore-control list-agent-runtimes --query "agentRuntimes[?contains(agentRuntimeName, '$RUNTIME')].agentRuntimeName" --output text | grep -q . \
  && die "a runtime named like $RUNTIME still exists"
note "ok: $ARM is gone"
