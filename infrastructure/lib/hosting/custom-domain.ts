import * as amplify from "aws-cdk-lib/aws-amplify";
import type { Construct } from "constructs";

export function customDomain(
  scope: Construct,
  domainName: string,
  app: amplify.CfnApp,
  branch: amplify.CfnBranch,
): amplify.CfnDomain {
  return new amplify.CfnDomain(scope, "WebsiteDomain", {
    appId: app.attrAppId,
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
