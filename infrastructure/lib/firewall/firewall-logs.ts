import * as wafv2 from "aws-cdk-lib/aws-wafv2";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { firewallLogGroupName } from "../settings/log-group-names.js";
import { logGroupArn } from "../shared/log-group-arn.js";
import { oneYearLogGroup } from "../shared/one-year-log-group.js";

export type FirewallLogs = {
  logGroupName: string;
  logging: wafv2.CfnLoggingConfiguration;
};

export function firewallLogs(
  scope: Construct,
  settings: CloneSettings,
  webAcl: wafv2.CfnWebACL,
): FirewallLogs {
  const name = firewallLogGroupName(settings.prefix);
  const logGroup = oneYearLogGroup(scope, "FirewallLogs", name);

  const destination = logGroupArn(scope, name);

  const logging = new wafv2.CfnLoggingConfiguration(scope, "FirewallLogging", {
    resourceArn: webAcl.attrArn,
    logDestinationConfigs: [destination],
  });

  logging.node.addDependency(logGroup);

  return {
    logGroupName: name,
    logging,
  };
}
