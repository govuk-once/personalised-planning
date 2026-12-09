import { Stack } from "aws-cdk-lib";
import * as cr from "aws-cdk-lib/custom-resources";
import type { Construct } from "constructs";

import { APP_REGION } from "../settings/regions.js";
import { headCommit } from "../source-commit.js";

export type WebsiteBranch = {
  appId: string;
  branchName: string;
  reason: string;
};

export function deployReason(): string {
  const commit = headCommit() ?? "an unknown commit";

  return `Deploy of ${commit}`;
}

export function buildWebsite(
  scope: Construct,
  website: WebsiteBranch
): cr.AwsCustomResource {
  const stack = Stack.of(scope);

  const branches = stack.formatArn({
    service: "amplify",
    region: APP_REGION,
    resource: "apps",
    resourceName: `${website.appId}/branches/*`,
  });

  const policy = cr.AwsCustomResourcePolicy.fromSdkCalls({
    resources: [branches],
  });

  const buildId = `${website.appId}-website-build`;
  const physicalResourceId = cr.PhysicalResourceId.of(buildId);

  const startJob = {
    service: "Amplify",
    action: "startJob",
    region: APP_REGION,
    parameters: {
      appId: website.appId,
      branchName: website.branchName,
      jobType: "RELEASE",
      jobReason: website.reason,
    },
    physicalResourceId,
    outputPaths: ["jobSummary.jobId"],
  };

  const startJobIfThere = {
    ...startJob,
    ignoreErrorCodesMatching: "NotFoundException",
  };

  return new cr.AwsCustomResource(scope, "WebsiteBuild", {
    onCreate: startJob,
    onUpdate: startJobIfThere,
    policy,
  });
}
