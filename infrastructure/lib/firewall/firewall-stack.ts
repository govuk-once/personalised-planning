import { Stack, type StackProps } from "aws-cdk-lib";
import type { Construct } from "constructs";

import type { Website } from "../hosting/hosting-stack.js";
import type { FirewallOutputName } from "../output-names.js";
import type { CloneSettings } from "../settings/clone-settings.js";
import { addOutputs } from "../shared/stack-outputs.js";
import { firewallLogs } from "./firewall-logs.js";
import { buildWebsite, deployReason } from "./website-build.js";
import { websiteFirewall } from "./web-acl.js";

type FirewallProps = StackProps & {
  settings: CloneSettings;
  website: Website;
};

export class FirewallStack extends Stack {
  constructor(scope: Construct, id: string, props: FirewallProps) {
    const { settings, website } = props;

    super(scope, id, props);

    const firewall = websiteFirewall(this, settings, website.appArn);
    const logs = firewallLogs(this, settings, firewall.webAcl);
    const build = buildWebsite(this, {
      appId: website.appId,
      branchName: settings.branch,
      reason: deployReason(),
    });

    build.node.addDependency(firewall.association);
    build.node.addDependency(logs.logging);

    const outputs: Record<FirewallOutputName, string> = {
      FirewallArn: firewall.webAcl.attrArn,
      FirewallLogGroup: logs.logGroupName,
    };

    addOutputs(this, outputs);
  }
}
