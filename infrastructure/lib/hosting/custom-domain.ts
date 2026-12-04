import * as amplify from "aws-cdk-lib/aws-amplify";
import type { Construct } from "constructs";

export function customDomain(
  scope: Construct,
  domainName: string,
  appId: string,
  branch: amplify.CfnBranch,
): amplify.CfnDomain {
  return new amplify.CfnDomain(scope, "WebsiteDomain", {
    appId,
    domainName,
    enableAutoSubDomain: false,
    subDomainSettings: [
      {
        prefix: "",
        branchName: branch.attrBranchName,
      },
    ],
  });
}
