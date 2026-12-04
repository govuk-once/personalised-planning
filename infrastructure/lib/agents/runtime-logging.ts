import * as agentcore from "aws-cdk-lib/aws-bedrockagentcore";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import {
  type AgentLogKind,
  agentLogGroupName,
  runtimeLogGroupName,
} from "../settings/log-group-names.js";
import { type AgentName, constructId } from "../settings/names.js";
import { oneYearLogGroup } from "../shared/one-year-log-group.js";
import { keepServiceLogGroup } from "../shared/service-log-group.js";

function delivered(
  scope: Construct,
  settings: CloneSettings,
  agent: AgentName,
  kind: AgentLogKind,
): agentcore.LoggingDestination {
  const name = agentLogGroupName(settings.prefix, agent, kind);
  const id = constructId(agent, kind, "logs");
  const logGroup = oneYearLogGroup(scope, id, name);

  return agentcore.LoggingDestination.cloudWatchLogs(logGroup);
}

export function runtimeLogging(
  scope: Construct,
  settings: CloneSettings,
  agent: AgentName,
): agentcore.LoggingConfig[] {
  const invocations = delivered(scope, settings, agent, "invocations");
  const usage = delivered(scope, settings, agent, "usage");

  return [
    {
      logType: agentcore.LogType.APPLICATION_LOGS,
      destination: invocations,
    },
    {
      logType: agentcore.LogType.USAGE_LOGS,
      destination: usage,
    },
  ];
}

export function keepRuntimeLogs(
  scope: Construct,
  agent: AgentName,
  runtime: agentcore.Runtime,
): void {
  const name = runtimeLogGroupName(runtime.agentRuntimeId);
  const id = constructId(agent, "runtime", "logs");

  keepServiceLogGroup(scope, id, name);
}
