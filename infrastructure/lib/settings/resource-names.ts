import { type AgentName, dashed } from "./names.js";

export const FIREWALL_SUFFIX = "-firewall";

export const SERVICE_GRAPH = "service-graph";

export const IMAGE_STEPS = ["start-image-build", "check-image-build"] as const;

export type ImageStep = (typeof IMAGE_STEPS)[number];

export function firewallStackName(prefix: string): string {
  return `${prefix}${FIREWALL_SUFFIX}`;
}

export function agentRoleName(prefix: string, agent: AgentName): string {
  const part = `${agent}-agent`;

  return dashed(prefix, part);
}

export function gatewayName(prefix: string): string {
  return dashed(prefix, SERVICE_GRAPH);
}

export function gatewayRoleName(prefix: string): string {
  const gateway = gatewayName(prefix);

  return `${gateway}-gateway`;
}

export function gatewayLogSourceName(prefix: string): string {
  return dashed(prefix, "gateway");
}

export function jobsTableName(prefix: string): string {
  return dashed(prefix, "jobs");
}

export function mcpFunctionName(prefix: string): string {
  const part = `${SERVICE_GRAPH}-mcp`;

  return dashed(prefix, part);
}

export function apiFunctionName(prefix: string): string {
  return dashed(prefix, "api");
}

export function workerFunctionName(prefix: string): string {
  return dashed(prefix, "worker");
}

export function imageBuildName(prefix: string): string {
  return dashed(prefix, "agent-images");
}

export function imageWaiterName(prefix: string): string {
  return dashed(prefix, "agent-images-waiter");
}

export function imageStepName(prefix: string, step: ImageStep): string {
  return dashed(prefix, step);
}

export function browserMonitoringName(prefix: string): string {
  return dashed(prefix, "browser-monitoring");
}

export function computeRoleName(prefix: string): string {
  return dashed(prefix, "website-compute");
}

export function visitsAlarmName(prefix: string): string {
  return dashed(prefix, "website-visits");
}

export function traceDeliveryName(prefix: string): string {
  return dashed(prefix, "trace-delivery");
}

export function sourceMapsBucketPrefix(prefix: string): string {
  return dashed(prefix, "source-maps-");
}

export function sourceMapsBucketName(prefix: string, account: string): string {
  const start = sourceMapsBucketPrefix(prefix);

  return `${start}${account}`;
}

export function secretsPrefix(prefix: string): string {
  return `${prefix}/`;
}
