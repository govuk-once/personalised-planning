import { Stack } from "aws-cdk-lib";
import * as amplify from "aws-cdk-lib/aws-amplify";
import type * as iam from "aws-cdk-lib/aws-iam";
import type * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import type { UserMonitoring } from "./user-monitoring.js";

export function branchVariables(api: lambda.IFunction) {
  return [
    {
      name: "BACKEND_FUNCTION_NAME",
      value: api.functionName,
    },
    {
      name: "BACKEND_REGION",
      value: api.env.region,
    },
    {
      name: "MOCK_MODE",
      value: "false",
    },
  ];
}

function monitoringVariables(monitoring: UserMonitoring) {
  const { monitor, sourceMaps } = monitoring;

  return [
    {
      name: "NEXT_PUBLIC_RUM_APP_MONITOR_ID",
      value: monitor.attrId,
    },
    {
      name: "NEXT_PUBLIC_RUM_REGION",
      value: Stack.of(monitor).region,
    },
    {
      name: "SOURCE_MAPS_BUCKET",
      value: sourceMaps.bucketName,
    },
  ];
}

export function amplifyBranch(
  scope: Construct,
  settings: CloneSettings,
  app: amplify.CfnApp,
  computeRole: iam.IRole,
  api: lambda.IFunction,
  monitoring: UserMonitoring,
): amplify.CfnBranch {
  const backend = branchVariables(api);
  const browser = monitoringVariables(monitoring);
  const environmentVariables = [...backend, ...browser];

  return new amplify.CfnBranch(scope, "WebsiteBranch", {
    appId: app.attrAppId,
    branchName: settings.branch,
    description: `Built from ${settings.branch}`,
    stage: "PRODUCTION",
    framework: "Next.js - SSR",
    enableAutoBuild: false,
    computeRoleArn: computeRole.roleArn,
    environmentVariables,
  });
}
