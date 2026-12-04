import type { AgentsStack } from "../agents/agents-stack.js";
import type { Website } from "../hosting/hosting-stack.js";
import type { JobsStack } from "../jobs/jobs-stack.js";
import type { ServiceGraphStack } from "../service-graph/service-graph-stack.js";
import {
  ACCOUNT_LOG_GROUPS,
  lambdaLogGroupName,
  runtimeLogGroupName,
} from "../settings/log-group-names.js";

export type WebsiteLogs = Pick<
  Website,
  "logGroupName" | "rumLogGroupName" | "rumAppMonitor"
>;

export type Parts = {
  serviceGraph: ServiceGraphStack;
  agents: AgentsStack;
  jobs: JobsStack;
  website: WebsiteLogs;
};

export type SessionLogs = {
  website: string;
  browser: string;
  api: string;
  worker: string;
  conversation: string;
  planner: string;
  serviceGraph: string;
  spans: string;
  claudeCalls: string;
};

export function sessionLogsOf(parts: Parts): SessionLogs {
  const { serviceGraph, agents, jobs, website } = parts;

  return {
    website: website.logGroupName,
    browser: website.rumLogGroupName,
    api: lambdaLogGroupName(jobs.api.functionName),
    worker: lambdaLogGroupName(jobs.worker.functionName),
    conversation: runtimeLogGroupName(agents.conversation.agentRuntimeId),
    planner: runtimeLogGroupName(agents.planner.agentRuntimeId),
    serviceGraph: lambdaLogGroupName(serviceGraph.mcp.functionName),
    spans: ACCOUNT_LOG_GROUPS.traces,
    claudeCalls: ACCOUNT_LOG_GROUPS.claudeCalls,
  };
}
