import { Stack, type StackProps } from "aws-cdk-lib";
import { Construct } from "constructs";

import { deployReason, buildWebsite } from "../firewall/website-build.js";
import { amplifyBranch } from "../hosting/amplify-branch.js";
import { customDomain } from "../hosting/custom-domain.js";
import type { CloneSettings } from "../settings/clone-settings.js";
import { websiteDomain } from "../settings/names.js";
import { addOutputs } from "../shared/stack-outputs.js";
import { sourceCommit } from "../source-commit.js";
import { previewBackend } from "./preview-backend.js";
import { sharedSite } from "./shared-site.js";

type PreviewProps = StackProps & {
  settings: CloneSettings;
};

export class PreviewStack extends Stack {
  constructor(scope: Construct, id: string, props: PreviewProps) {
    const { settings } = props;

    super(scope, id, props);

    const site = sharedSite();
    const backend = previewBackend(this, settings, site);
    const domainName = websiteDomain(settings.address);
    const reason = `${deployReason()}, ${settings.preview}`;
    const website = new Construct(this, "Website");

    const branch = amplifyBranch(website, settings, {
      appId: site.appId,
      stage: "DEVELOPMENT",
      computeRoleArn: backend.computeRoleArn,
      apiName: backend.apiName,
      monitorId: site.monitorId,
      sourceMapsBucket: site.sourceMapsBucket,
    });

    const domain = customDomain(website, domainName, site.appId, branch);

    buildWebsite(website, {
      appId: site.appId,
      branchName: branch.attrBranchName,
      reason,
    });

    addOutputs(this, {
      ...backend.outputs,
      WebsiteUrl: `https://${domain.domainName}`,
      AmplifyAppId: site.appId,
      WebsiteBranch: branch.attrBranchName,
      Preview: settings.preview,
      ApiFunction: backend.apiName,
      SourceCommit: sourceCommit(),
    });
  }
}
