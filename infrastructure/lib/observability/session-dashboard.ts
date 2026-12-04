import { Duration, Stack } from "aws-cdk-lib";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import type { Construct } from "constructs";

import {
  browserSessionsUrl,
  sessionTracesUrl,
  traceMapUrl,
  traceSearchUrl,
} from "./console-links.js";
import { SESSION } from "./session-queries.js";

import type { SessionLogs } from "./session-logs.js";
import { sessionTables } from "./session-widgets.js";

export type Observed = {
  name: string;
  traceGroup: string;
  monitor: string;
  logs: SessionLogs;
};

function links(region: string, observed: Observed): cloudwatch.TextWidget {
  const traces = sessionTracesUrl(region, SESSION);
  const search = traceSearchUrl(region);
  const map = traceMapUrl(region, observed.traceGroup);
  const browser = browserSessionsUrl(region, observed.monitor, SESSION);

  const all = [
    `[Traces](${traces})`,
    `[Find a trace](${search})`,
    `[Trace map](${map})`,
    `[Browser sessions](${browser})`,
  ];

  const text = all.join(" · ");

  return new cloudwatch.TextWidget({
    markdown: `## Links\n${text}`,
    width: 24,
    height: 2,
  });
}

export function sessionDashboard(
  scope: Construct,
  observed: Observed,
): cloudwatch.Dashboard {
  const { account, region } = Stack.of(scope);
  const tables = sessionTables(observed.logs, account);
  const linkRow = [links(region, observed)];

  const session = new cloudwatch.DashboardVariable({
    id: "session",
    label: "Session id",
    type: cloudwatch.VariableType.PATTERN,
    inputType: cloudwatch.VariableInputType.INPUT,
    value: SESSION,
    defaultValue: cloudwatch.DefaultValue.value(SESSION),
  });

  return new cloudwatch.Dashboard(scope, "Sessions", {
    dashboardName: observed.name,
    defaultInterval: Duration.hours(12),
    variables: [session],
    widgets: [linkRow, ...tables],
  });
}
