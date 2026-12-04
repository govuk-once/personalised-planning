import { type AgentName, DEFAULT_ENDPOINT, idsOf } from "./names.js";

const AMPLIFY = "/aws/amplify";
const AGENT_RUNTIMES = "/aws/bedrock-agentcore/runtimes";
const FIREWALL = "aws-waf-logs";
const LAMBDA = "/aws/lambda";
const CODEBUILD = "/aws/codebuild";
const DELIVERED = "/aws/vendedlogs/bedrock-agentcore";
const STATE_MACHINES = "/aws/vendedlogs/states";
const RUM = "/aws/vendedlogs/RUMService_";
const LOWERCASE = "abcdefghijklmnopqrstuvwxyz";
const ALLOWED = `${LOWERCASE}${LOWERCASE.toUpperCase()}0123456789.-_/#`;

export const ACCOUNT_LOG_GROUPS = {
  claudeCalls: "bedrock-model-invocation-logs",
  traces: "aws/spans",
  metrics: "/aws/application-signals/data",
};

export type AgentLogKind = "invocations" | "usage";

export function websiteLogGroupName(appId: string): string {
  return `${AMPLIFY}/${appId}`;
}

export function runtimeLogGroupName(runtimeId: string): string {
  return `${AGENT_RUNTIMES}/${runtimeId}-${DEFAULT_ENDPOINT}`;
}

export function runtimeLogGroupNames(runtimeName: string): string {
  const ids = idsOf(runtimeName);

  return `${AGENT_RUNTIMES}/${ids}`;
}

export function runtimeLogGroupPrefix(runtimeName: string): string {
  return `${AGENT_RUNTIMES}/${runtimeName}-`;
}

export function firewallLogGroupName(prefix: string): string {
  return `${FIREWALL}-${prefix}`;
}

export function lambdaLogGroupName(functionName: string): string {
  return `${LAMBDA}/${functionName}`;
}

function allowed(character: string): string {
  if (ALLOWED.includes(character)) {
    return character;
  }

  return "-";
}

export function helperLogGroupName(constructPath: string): string {
  const characters = [...constructPath];
  const name = characters.map(allowed).join("");

  return lambdaLogGroupName(name);
}

export function helperLogGroupPrefix(stackName: string): string {
  return `${LAMBDA}/${stackName}/`;
}

export function codeBuildLogGroupName(projectName: string): string {
  return `${CODEBUILD}/${projectName}`;
}

export function deliveredLogGroupPrefix(prefix: string): string {
  return `${DELIVERED}/${prefix}/`;
}

export function gatewayLogGroupName(prefix: string): string {
  const start = deliveredLogGroupPrefix(prefix);

  return `${start}gateway`;
}

export function agentLogGroupName(
  prefix: string,
  agent: AgentName,
  kind: AgentLogKind,
): string {
  const start = deliveredLogGroupPrefix(prefix);

  return `${start}${agent}/${kind}`;
}

export function stateMachineLogGroupName(name: string): string {
  return `${STATE_MACHINES}/${name}`;
}

export function rumLogGroupPrefix(monitorName: string): string {
  return `${RUM}${monitorName}`;
}
