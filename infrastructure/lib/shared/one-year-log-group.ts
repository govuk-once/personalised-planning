import { RemovalPolicy } from "aws-cdk-lib";
import * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";

import { LOG_RETENTION_DAYS } from "../settings/retention.js";

export const ONE_YEAR: logs.RetentionDays = LOG_RETENTION_DAYS;

export function oneYearLogGroup(
  scope: Construct,
  id: string,
  logGroupName?: string,
): logs.LogGroup {
  return new logs.LogGroup(scope, id, {
    logGroupName,
    retention: ONE_YEAR,
    removalPolicy: RemovalPolicy.DESTROY,
  });
}
