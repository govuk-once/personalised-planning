import { Stack } from "aws-cdk-lib";
import * as xray from "aws-cdk-lib/aws-xray";
import type { Construct } from "constructs";

import { dashboardUrl, traceMapUrl } from "./console-links.js";

import type { CloneSettings } from "../settings/clone-settings.js";
import {
  sessionDashboardName,
  traceGroupName,
} from "../settings/observability-names.js";
import { sessionDashboard } from "./session-dashboard.js";
import { type Parts, sessionLogsOf } from "./session-logs.js";

export type SessionLinks = {
  dashboard: string;
  traceMap: string;
};

function traceGroup(scope: Construct, name: string, apiName: string) {
  return new xray.CfnGroup(scope, "TraceGroup", {
    groupName: name,
    filterExpression: `service("${apiName}")`,
    insightsConfiguration: {
      insightsEnabled: false,
      notificationsEnabled: false,
    },
  });
}

export function observeSessions(
  scope: Construct,
  settings: CloneSettings,
  parts: Parts,
): SessionLinks {
  const { region } = Stack.of(scope);
  const groupName = traceGroupName(settings.prefix);
  const name = sessionDashboardName(settings.prefix);
  const logs = sessionLogsOf(parts);
  const apiName = parts.jobs.api.functionName;

  traceGroup(scope, groupName, apiName);

  const dashboard = sessionDashboard(scope, {
    name,
    traceGroup: groupName,
    monitor: parts.hosting.website.rumAppMonitor,
    logs,
  });

  return {
    dashboard: dashboardUrl(region, dashboard.dashboardName),
    traceMap: traceMapUrl(region, groupName),
  };
}
