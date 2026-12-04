import * as wafv2 from "aws-cdk-lib/aws-wafv2";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { websiteDomain } from "../settings/names.js";
import { firewallName } from "../settings/website-names.js";
import { vpnAddresses } from "./vpn-addresses.js";
import { firewallRules } from "./web-acl-rules.js";

export type Firewall = {
  webAcl: wafv2.CfnWebACL;
  association: wafv2.CfnWebACLAssociation;
};

export function websiteFirewall(
  scope: Construct,
  settings: CloneSettings,
  appArn: string,
): Firewall {
  const name = firewallName(settings.prefix);
  const vpns = vpnAddresses(scope, settings);
  const domain = websiteDomain(settings.address);
  const rules = firewallRules(vpns.attrArn, domain);

  const webAcl = new wafv2.CfnWebACL(scope, "Firewall", {
    name,
    description: "GDS VPNs only",
    scope: "CLOUDFRONT",
    defaultAction: {
      block: {},
    },
    rules,
    visibilityConfig: {
      sampledRequestsEnabled: true,
      cloudWatchMetricsEnabled: true,
      metricName: name,
    },
  });

  const association = new wafv2.CfnWebACLAssociation(
    scope,
    "FirewallOnWebsite",
    {
      resourceArn: appArn,
      webAclArn: webAcl.attrArn,
    },
  );

  return {
    webAcl,
    association,
  };
}
