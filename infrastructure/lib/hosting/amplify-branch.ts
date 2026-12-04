import * as amplify from "aws-cdk-lib/aws-amplify";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { APP_REGION } from "../settings/regions.js";

export type BranchParts = {
  appId: string;
  stage: string;
  computeRoleArn: string;
  apiName: string;
  monitorId: string;
  sourceMapsBucket: string;
};

export function backendVariables(apiName: string) {
  return [
    {
      name: "BACKEND_FUNCTION_NAME",
      value: apiName,
    },
    {
      name: "BACKEND_REGION",
      value: APP_REGION,
    },
    {
      name: "MOCK_MODE",
      value: "false",
    },
  ];
}

function monitoringVariables(parts: BranchParts) {
  return [
    {
      name: "NEXT_PUBLIC_RUM_APP_MONITOR_ID",
      value: parts.monitorId,
    },
    {
      name: "NEXT_PUBLIC_RUM_REGION",
      value: APP_REGION,
    },
    {
      name: "SOURCE_MAPS_BUCKET",
      value: parts.sourceMapsBucket,
    },
  ];
}

export function amplifyBranch(
  scope: Construct,
  settings: CloneSettings,
  parts: BranchParts,
): amplify.CfnBranch {
  const backend = backendVariables(parts.apiName);
  const browser = monitoringVariables(parts);
  const environmentVariables = [...backend, ...browser];

  return new amplify.CfnBranch(scope, "WebsiteBranch", {
    appId: parts.appId,
    branchName: settings.branch,
    description: `Built from ${settings.branch}`,
    stage: parts.stage,
    framework: "Next.js - SSR",
    enableAutoBuild: false,
    computeRoleArn: parts.computeRoleArn,
    environmentVariables,
  });
}
