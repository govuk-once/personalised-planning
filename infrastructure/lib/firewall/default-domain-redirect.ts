import type * as wafv2 from "aws-cdk-lib/aws-wafv2";

type Rule = wafv2.CfnWebACL.RuleProperty;

type Placing = Pick<Rule, "priority" | "visibilityConfig">;

export const REDIRECT_RULE = "DefaultDomainRedirect";

const ON_AMPLIFYAPP = {
  byteMatchStatement: {
    fieldToMatch: {
      singleHeader: {
        Name: "host",
      },
    },
    positionalConstraint: "ENDS_WITH",
    searchString: ".amplifyapp.com",
    textTransformations: [
      {
        priority: 0,
        type: "LOWERCASE",
      },
    ],
  },
};

export function redirectToOwnDomain(
  vpnAddressesArn: string,
  domain: string,
  placing: Placing,
): Rule {
  const fromTheVpns = {
    ipSetReferenceStatement: {
      arn: vpnAddressesArn,
    },
  };

  return {
    name: REDIRECT_RULE,
    ...placing,
    statement: {
      andStatement: {
        statements: [ON_AMPLIFYAPP, fromTheVpns],
      },
    },
    action: {
      block: {
        customResponse: {
          responseCode: 302,
          responseHeaders: [
            {
              name: "location",
              value: `https://${domain}/`,
            },
          ],
        },
      },
    },
  };
}
