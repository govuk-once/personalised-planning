import type { Construct } from "constructs";

import { AgentsStack } from "../agents/agents-stack.js";
import { computeRole } from "../hosting/compute-role.js";
import { JobsStack } from "../jobs/jobs-stack.js";
import { observeSessions } from "../observability/observe-sessions.js";
import { ServiceGraphStack } from "../service-graph/service-graph-stack.js";
import type { CloneSettings } from "../settings/clone-settings.js";
import { websiteLogGroupName } from "../settings/log-group-names.js";
import { PREVIEWS_SITE, prefixOf } from "../settings/names.js";
import { browserMonitoringName } from "../settings/resource-names.js";
import type { SharedSite } from "./shared-site.js";

export type Backend = {
  apiName: string;
  computeRoleArn: string;
  outputs: Record<string, string>;
};

function sharedBackend(site: SharedSite): Backend {
  return {
    apiName: site.apiName,
    computeRoleArn: site.computeRoleArn,
    outputs: {},
  };
}

function ownBackend(
  scope: Construct,
  settings: CloneSettings,
  site: SharedSite,
): Backend {
  const previews = prefixOf(PREVIEWS_SITE);

  const serviceGraph = new ServiceGraphStack(scope, "ServiceGraph", {
    settings,
  });

  const agents = new AgentsStack(scope, "Agents", {
    settings,
    gateway: serviceGraph.gateway,
    gatewayUrl: serviceGraph.gatewayUrl,
  });

  const jobs = new JobsStack(scope, "Jobs", {
    settings,
    agents,
  });

  const compute = computeRole(scope, settings, jobs.api);

  const sessions = observeSessions(scope, settings, {
    serviceGraph,
    agents,
    jobs,
    website: {
      logGroupName: websiteLogGroupName(site.appId),
      rumLogGroupName: site.rumLogGroupName,
      rumAppMonitor: browserMonitoringName(previews),
    },
  });

  return {
    apiName: jobs.api.functionName,
    computeRoleArn: compute.roleArn,
    outputs: {
      WorkerFunction: jobs.worker.functionName,
      PlannerRuntimeId: agents.planner.agentRuntimeId,
      ConversationRuntimeId: agents.conversation.agentRuntimeId,
      SessionDashboard: sessions.dashboard,
      TraceMap: sessions.traceMap,
    },
  };
}

export function previewBackend(
  scope: Construct,
  settings: CloneSettings,
  site: SharedSite,
): Backend {
  if (settings.preview === "everything") {
    return ownBackend(scope, settings, site);
  }

  return sharedBackend(site);
}
