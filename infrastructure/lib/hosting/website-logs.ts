import type * as amplify from "aws-cdk-lib/aws-amplify";
import type * as iam from "aws-cdk-lib/aws-iam";
import type * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";

import { websiteLogGroupName } from "../settings/log-group-names.js";
import { oneYearLogGroup } from "../shared/one-year-log-group.js";
import { allowServerLogs } from "./service-role.js";

export function websiteLogs(
  scope: Construct,
  app: amplify.CfnApp,
  serviceRole: iam.Role,
): logs.LogGroup {
  const name = websiteLogGroupName(app.attrAppId);
  const logGroup = oneYearLogGroup(scope, "WebsiteLogs", name);

  allowServerLogs(serviceRole, logGroup);

  return logGroup;
}
