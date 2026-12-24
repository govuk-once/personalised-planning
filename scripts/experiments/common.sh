# Shared settings for the experiment arm scripts. Sourced, not run.
#
# AWS credentials come from your shell (gds-cli aws <profile> -e). Nothing here
# reads or stores them.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
GRAPH_SERVER_DIR="$REPO_ROOT/mcp-servers/service-graph"
TOOL_SCHEMAS_DIR="$REPO_ROOT/agentcore/tool-schemas"

export AWS_REGION="${AWS_REGION:-eu-west-2}"
export AWS_PAGER=""

ARM_PREFIX="sg-exp-"
WEB_CACHE_TABLE="sg-exp-web-cache"
GATEWAY_TARGET="govuk-graph-lambda-target"

die() { echo "error: $*" >&2; exit 1; }
note() { echo "$*" >&2; }

need() {
  for cmd in "$@"; do
    command -v "$cmd" >/dev/null || die "$cmd is not installed"
  done
}

# Arm names become Lambda and gateway names: lower case, digits and hyphens.
check_arm_name() {
  [[ "$1" =~ ^[a-z][a-z0-9-]{0,40}[a-z0-9]$ ]] \
    || die "arm name '$1': use lower case letters, digits and hyphens (e.g. baseline-web)"
}

lambda_name() { echo "${ARM_PREFIX}$1"; }

lambda_exists() {
  aws lambda get-function --function-name "$1" >/dev/null 2>&1
}

# Base64 client context naming a tool, as the gateway sends it.
tool_context() {
  printf '{"custom":{"bedrockAgentCoreToolName":"%s___%s"}}' "$GATEWAY_TARGET" "$1" | base64 | tr -d '\n'
}

# The deployed gateway's MCP URL. The CDK names a gateway <project>-<name> (for
# example PersonalisedPlanning-sg-exp-baseline); `agentcore status` gives no URL,
# so this asks AgentCore for the gateway by that name.
PROJECT_NAME="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["name"])' "$REPO_ROOT/agentcore/agentcore.json")"

gateway_url() {
  local deployed="${PROJECT_NAME}-$1" id url
  id="$(aws bedrock-agentcore-control list-gateways \
    --query "items[?name=='$deployed'].gatewayId | [0]" --output text)" \
    || die "could not list gateways; check your AWS credentials and region ($AWS_REGION)"
  [[ -n "$id" && "$id" != "None" ]] \
    || die "no gateway $deployed in $AWS_REGION; deploy it (cd agentcore && agentcore deploy) or pass --gateway-url"
  url="$(aws bedrock-agentcore-control get-gateway --gateway-identifier "$id" \
    --query gatewayUrl --output text)" || die "could not read gateway $deployed ($id)"
  echo "$url"
}
