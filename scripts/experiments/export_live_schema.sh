#!/usr/bin/env bash
# Export the production gateway target's tool schema to agentcore/tool-schemas/graph.json.
#
#   scripts/experiments/export_live_schema.sh --gateway-id <id> [--target-id <id>]
#
# Reads the inline tool schema of the production gateway's Lambda target (named
# govuk-graph-lambda-target, so --target-id is optional), checks its tool names
# are exactly the tools graph-server.ts registers for the baseline variant, and
# writes it. graph.json in the repo starts as a copy generated from the server
# (scripts/export_tool_schemas.ts); this replaces it with what production serves.
# Find the gateway ID with: aws bedrock-agentcore-control list-gateways
set -euo pipefail
source "$(dirname "$0")/common.sh"

GATEWAY_ID="" TARGET_ID=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --gateway-id) GATEWAY_ID="$2"; shift 2 ;;
    --target-id) TARGET_ID="$2"; shift 2 ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown option $1" ;;
  esac
done
[[ -n "$GATEWAY_ID" ]] || die "--gateway-id is required"
need aws node python3

if [[ -z "$TARGET_ID" ]]; then
  TARGET_ID="$(aws bedrock-agentcore-control list-gateway-targets --gateway-identifier "$GATEWAY_ID" \
    --query "items[?name=='$GATEWAY_TARGET'].targetId | [0]" --output text)"
  [[ -n "$TARGET_ID" && "$TARGET_ID" != "None" ]] || die "no target named $GATEWAY_TARGET on $GATEWAY_ID"
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/sg-schema.XXXXXX")"
aws bedrock-agentcore-control get-gateway-target --gateway-identifier "$GATEWAY_ID" \
  --target-id "$TARGET_ID" --output json > "$WORK/target.json"
(cd "$GRAPH_SERVER_DIR" && node --import tsx scripts/export_tool_schemas.ts baseline "$WORK/server.json" 2>/dev/null)

python3 - "$WORK/target.json" "$WORK/server.json" "$TOOL_SCHEMAS_DIR/graph.json" <<'PY'
import json, sys
target, server, out = sys.argv[1:]
cfg = json.load(open(target))["targetConfiguration"]["mcp"]["lambda"]["toolSchema"]
if "inlinePayload" not in cfg:
    sys.exit(f"error: the target's tool schema isn't inline ({list(cfg)}); export it by hand")
live = sorted(cfg["inlinePayload"], key=lambda t: t["name"])
live_names = [t["name"] for t in live]
server_names = [t["name"] for t in json.load(open(server))]
if live_names != server_names:
    sys.exit(
        "error: production's tools don't match graph-server.ts's baseline tools\n"
        f"  production: {live_names}\n  server:     {server_names}\n"
        "Redeploy the production Lambda and its target first, or check which is out of date."
    )
json.dump(live, open(out, "w"), indent=2)
open(out, "a").write("\n")
print(f"wrote {out}: {', '.join(live_names)}", file=sys.stderr)
PY
rm -rf "$WORK"
