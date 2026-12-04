import * as iam from "aws-cdk-lib/aws-iam";
import * as cr from "aws-cdk-lib/custom-resources";
import type { Construct } from "constructs";

import { logGroupAndStreams } from "./log-group-arn.js";
import { ONE_YEAR } from "./one-year-log-group.js";

function access(
  scope: Construct,
  logGroupName: string,
): cr.AwsCustomResourcePolicy {
  const resources = logGroupAndStreams(scope, logGroupName);

  const statement = new iam.PolicyStatement({
    actions: [
      "logs:CreateLogGroup",
      "logs:PutRetentionPolicy",
      "logs:DeleteLogGroup",
    ],
    resources,
  });

  return cr.AwsCustomResourcePolicy.fromStatements([statement]);
}

export function keepServiceLogGroup(
  scope: Construct,
  id: string,
  logGroupName: string,
): void {
  const policy = access(scope, logGroupName);
  const groupId = `${id}Group`;
  const retentionId = `${id}Retention`;
  const retentionName = `${logGroupName}-retention`;
  const groupResourceId = cr.PhysicalResourceId.of(logGroupName);
  const retentionResourceId = cr.PhysicalResourceId.of(retentionName);
  const parameters = {
    logGroupName,
  };

  const create = {
    service: "CloudWatchLogs",
    action: "createLogGroup",
    parameters,
    physicalResourceId: groupResourceId,
    ignoreErrorCodesMatching: "ResourceAlreadyExistsException",
  };

  const created = new cr.AwsCustomResource(scope, groupId, {
    onCreate: create,
    onUpdate: create,
    onDelete: {
      service: "CloudWatchLogs",
      action: "deleteLogGroup",
      parameters,
      ignoreErrorCodesMatching: "ResourceNotFoundException",
    },
    policy,
  });

  const keepForAYear = {
    service: "CloudWatchLogs",
    action: "putRetentionPolicy",
    parameters: {
      logGroupName,
      retentionInDays: ONE_YEAR,
    },
    physicalResourceId: retentionResourceId,
  };

  const retention = new cr.AwsCustomResource(scope, retentionId, {
    onCreate: keepForAYear,
    onUpdate: keepForAYear,
    policy,
  });

  retention.node.addDependency(created);
}
