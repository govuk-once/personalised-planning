import type * as wafv2 from "aws-cdk-lib/aws-wafv2";

import {
  REDIRECT_RULE,
  redirectToOwnDomain,
} from "./default-domain-redirect.js";

type Rule = wafv2.CfnWebACL.RuleProperty;

export const VPN_RULE = "VpnMatchRule";

function visibility(metricName: string) {
  return {
    sampledRequestsEnabled: true,
    cloudWatchMetricsEnabled: true,
    metricName,
  };
}

function managedRules(priority: number, name: string, overrides = {}): Rule {
  const ruleName = `AWS-${name}`;
  const visibilityConfig = visibility(ruleName);

  return {
    name: ruleName,
    priority,
    statement: {
      managedRuleGroupStatement: {
        vendorName: "AWS",
        name,
        ...overrides,
      },
    },
    overrideAction: {
      none: {},
    },
    visibilityConfig,
  };
}

const COUNT_LARGE_BODIES = {
  ruleActionOverrides: [
    {
      name: "SizeRestrictions_BODY",
      actionToUse: {
        count: {},
      },
    },
  ],
};

function allowTheVpns(vpnAddressesArn: string): Rule {
  return {
    name: VPN_RULE,
    priority: 4,
    statement: {
      ipSetReferenceStatement: {
        arn: vpnAddressesArn,
      },
    },
    action: {
      allow: {},
    },
    visibilityConfig: visibility(VPN_RULE),
  };
}

export function firewallRules(vpnAddressesArn: string, domain: string): Rule[] {
  const reputation = managedRules(0, "AWSManagedRulesAmazonIpReputationList");
  const common = managedRules(
    1,
    "AWSManagedRulesCommonRuleSet",
    COUNT_LARGE_BODIES,
  );
  const badInputs = managedRules(2, "AWSManagedRulesKnownBadInputsRuleSet");
  const redirect = redirectToOwnDomain(vpnAddressesArn, domain, {
    priority: 3,
    visibilityConfig: visibility(REDIRECT_RULE),
  });
  const vpns = allowTheVpns(vpnAddressesArn);

  return [reputation, common, badInputs, redirect, vpns];
}
