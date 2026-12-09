import {
  CfnParameter,
  type CfnParameterProps,
  type NestedStack,
  type Stack,
} from "aws-cdk-lib";

const SIGN_IN_PARAMETER = "WebsitePassword";

const TOKEN_PARAMETER = "GitHubToken";

const EMAIL_PARAMETER = "AlarmEmail";

export type SiteParameters = {
  githubToken: CfnParameter;
  sitePassword: CfnParameter;
  alarmEmail: CfnParameter;
};

function given(
  stack: Stack | NestedStack,
  name: string,
  props: CfnParameterProps = {}
): CfnParameter {
  return new CfnParameter(stack, name, {
    ...props,
    type: "String",
  });
}

export function siteParameters(stack: Stack): SiteParameters {
  const sitePassword = given(stack, SIGN_IN_PARAMETER, {
    noEcho: true,
    minLength: 8,
    description: "The website's password",
  });

  const githubToken = given(stack, TOKEN_PARAMETER, {
    noEcho: true,
    allowedPattern: String.raw`^github_pat_\w+$`,
    constraintDescription: "must be a fine-grained GitHub token (github_pat_…)",
    description: "Lets Amplify connect a new site to the repository",
  });

  const alarmEmail = given(stack, EMAIL_PARAMETER, {
    allowedPattern: "^[^@ ]+@[^@ ]+$",
    constraintDescription: "must be an email address",
    description: "Where the visits alarm is sent",
  });

  return {
    githubToken,
    sitePassword,
    alarmEmail,
  };
}

export function nestedSiteParameters(stack: NestedStack): SiteParameters {
  const githubToken = given(stack, TOKEN_PARAMETER, {
    noEcho: true,
  });
  const sitePassword = given(stack, SIGN_IN_PARAMETER, {
    noEcho: true,
  });
  const alarmEmail = given(stack, EMAIL_PARAMETER);

  return {
    githubToken,
    sitePassword,
    alarmEmail,
  };
}

export function passSiteParameters(
  from: SiteParameters,
  to: NestedStack
): void {
  to.setParameter(TOKEN_PARAMETER, from.githubToken.valueAsString);
  to.setParameter(SIGN_IN_PARAMETER, from.sitePassword.valueAsString);
  to.setParameter(EMAIL_PARAMETER, from.alarmEmail.valueAsString);
}
