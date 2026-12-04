import type { Construct } from "constructs";

import type { AgentsStack } from "./agents/agents-stack.js";
import type { HostingStack } from "./hosting/hosting-stack.js";
import type { JobsStack } from "./jobs/jobs-stack.js";
import type { SessionLinks } from "./observability/observe-sessions.js";
import type { OutputName } from "./output-names.js";
import type { ServiceGraphStack } from "./service-graph/service-graph-stack.js";
import type { CloneSettings } from "./settings/clone-settings.js";
import { addOutputs } from "./shared/stack-outputs.js";
import { sourceCommit } from "./source-commit.js";

type Parts = {
  settings: CloneSettings;
  sitePassword: string;
  sessions: SessionLinks;
  serviceGraph: ServiceGraphStack;
  agents: AgentsStack;
  jobs: JobsStack;
  hosting: HostingStack;
};

function outputsOf(parts: Parts): Record<OutputName, string> {
  const { settings, sessions, serviceGraph, agents, jobs, hosting } = parts;
  const commit = sourceCommit();

  return {
    WebsiteUrl: hosting.website.url,
    AmplifyUrl: hosting.website.amplifyUrl,
    SiteUser: settings.siteUser,
    SitePassword: parts.sitePassword,
    AmplifyAppId: hosting.website.appId,
    WebsiteBranch: hosting.website.branchName,
    WebsiteLogGroup: hosting.website.logGroupName,
    RumAppMonitor: hosting.website.rumAppMonitor,
    RumLogGroup: hosting.website.rumLogGroupName,
    SourceMapsBucket: hosting.website.sourceMapsBucket,
    VisitsAlarm: hosting.website.visitsAlarm,
    ApiFunction: jobs.api.functionName,
    WorkerFunction: jobs.worker.functionName,
    JobsTable: jobs.table.tableName,
    PlannerRuntimeId: agents.planner.agentRuntimeId,
    PlannerRuntimeArn: agents.planner.agentRuntimeArn,
    ConversationRuntimeId: agents.conversation.agentRuntimeId,
    ConversationRuntimeArn: agents.conversation.agentRuntimeArn,
    GatewayId: serviceGraph.gateway.gatewayId,
    GatewayUrl: serviceGraph.gatewayUrl,
    SessionDashboard: sessions.dashboard,
    TraceMap: sessions.traceMap,
    SourceCommit: commit,
  };
}

export function applicationOutputs(scope: Construct, parts: Parts): void {
  const outputs = outputsOf(parts);

  addOutputs(scope, outputs);
}
