#!/usr/bin/env bash
# Check a deployed arm serves what its variant should.
#
#   scripts/experiments/smoke_arm.sh <arm> --variant <list> [--blocked] [--gateway-url <url>]
#
# 1. Lists the tools the arm's gateway (sg-exp-<arm>) serves and compares them with
#    the tools graph-server.ts registers for --variant, each prefixed
#    govuk-graph-lambda-target___.
# 2. Calls one tool on the Lambda and checks its startup log line names --variant
#    and the --blocked setting.
# Exits 1, naming what differs, if either check fails. Without --gateway-url the
# URL is looked up from AgentCore by the gateway's deployed name.
set -euo pipefail
source "$(dirname "$0")/common.sh"

[[ $# -ge 1 && "$1" != -* ]] || { sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
ARM="$1"; shift
VARIANT="" BLOCKED=false URL=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --variant) VARIANT="$2"; shift 2 ;;
    --blocked) BLOCKED=true; shift ;;
    --gateway-url) URL="$2"; shift 2 ;;
    *) die "unknown option $1" ;;
  esac
done
check_arm_name "$ARM"
[[ -n "$VARIANT" ]] || die "--variant is required"
need aws node python3
NAME="$(lambda_name "$ARM")"
[[ -n "$URL" ]] || URL="$(gateway_url "$NAME")"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/sg-smoke.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
FAILED=0

# 1. Tools
(cd "$GRAPH_SERVER_DIR" && node --import tsx scripts/export_tool_schemas.ts "$VARIANT" "$WORK/expected.json" 2>/dev/null)
python3 -c 'import json,sys; print("\n".join(sorted(sys.argv[2] + "___" + t["name"] for t in json.load(open(sys.argv[1])))))' \
  "$WORK/expected.json" "$GATEWAY_TARGET" > "$WORK/expected.txt"
(cd "$GRAPH_SERVER_DIR" && node --import tsx scripts/list_gateway_tools.ts "$URL") > "$WORK/listed.txt"
if diff -u "$WORK/expected.txt" "$WORK/listed.txt" > "$WORK/tools.diff"; then
  note "ok: $NAME's gateway lists the $(wc -l < "$WORK/expected.txt" | tr -d ' ') tools of $VARIANT"
else
  note "FAIL: $NAME's gateway tools differ from variant $VARIANT (- expected, + listed):"
  sed -n '3,$p' "$WORK/tools.diff" | grep '^[-+]' >&2 || true
  FAILED=1
fi

# 2. The Lambda's startup line
TOOL="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[0]["name"])' "$WORK/expected.json")"
ARGS='{}'
[[ "$TOOL" == search_govuk ]] && ARGS='{"query":"driving licence"}'
[[ "$TOOL" == fetch_govuk_page ]] && ARGS='{"url":"https://www.gov.uk/driving-licence"}'
SINCE_MS=$(( ($(date +%s) - 30) * 1000 ))
aws lambda invoke --function-name "$NAME" --client-context "$(tool_context "$TOOL")" \
  --cli-binary-format raw-in-base64-out --payload "$ARGS" "$WORK/out.json" > "$WORK/invoke.json"
INVOKE_ERROR="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("FunctionError", ""))' "$WORK/invoke.json")"
LINE=""
for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
  sleep 5
  LINE="$(aws logs filter-log-events --log-group-name "/aws/lambda/$NAME" \
    --start-time "$SINCE_MS" --filter-pattern '"Graph server started"' \
    --query 'events[-1].message' --output text 2>/dev/null || true)"
  [[ -n "$LINE" && "$LINE" != "None" ]] && break
done
if [[ -z "$LINE" || "$LINE" == "None" ]]; then
  note "FAIL: no 'Graph server started' line in /aws/lambda/$NAME within 60s of calling $TOOL"
  [[ -n "$INVOKE_ERROR" ]] && note "  the invoke returned FunctionError=$INVOKE_ERROR"
  note "  the Lambda replied: $(head -c 400 "$WORK/out.json")"
  note "  its last log lines since the call:"
  aws logs filter-log-events --log-group-name "/aws/lambda/$NAME" --start-time "$SINCE_MS" \
    --query 'events[-15:].message' --output text 2>&1 | tr '\t' '\n' | sed 's/^/    /' | cut -c1-300 >&2 || true
  FAILED=1
else
  if python3 - "$LINE" "$VARIANT" "$BLOCKED" <<'PY'
import json, re, sys
line, variant, blocked = sys.argv[1], sys.argv[2], sys.argv[3] == "true"
start = json.loads(line[line.index("{"):line.rindex("}") + 1])
problems = []
if start.get("variant") != variant:
    problems.append(f"variant is {start.get('variant')!r}, not {variant!r}")
if start.get("block_step_by_step") is not blocked:
    problems.append(f"block_step_by_step is {start.get('block_step_by_step')}, not {blocked}")
if start.get("graph_version", "unknown") == "unknown":
    problems.append("graph_version is unknown")
for p in problems:
    print(f"FAIL: {p}", file=sys.stderr)
print(f"startup line: graph_version {start.get('graph_version')}, variant {start.get('variant')}, "
      f"blocked {start.get('block_step_by_step')}", file=sys.stderr)
sys.exit(1 if problems else 0)
PY
  then note "ok: $NAME logs variant $VARIANT, blocked $BLOCKED"
  else FAILED=1
  fi
fi
exit "$FAILED"
