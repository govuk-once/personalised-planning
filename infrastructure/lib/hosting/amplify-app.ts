import * as amplify from "aws-cdk-lib/aws-amplify";
import type * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { websiteAppName } from "../settings/website-names.js";
import { WEBSITE_ROOT, websiteBuildSpec } from "./build-spec.js";

const APP_VARIABLES = [
  {
    name: "AMPLIFY_MONOREPO_APP_ROOT",
    value: WEBSITE_ROOT,
  },
  {
    name: "AMPLIFY_DIFF_DEPLOY",
    value: "false",
  },
];

export type GivenOnce = {
  githubToken: string;
  sitePassword: string;
};

export function amplifyApp(
  scope: Construct,
  settings: CloneSettings,
  serviceRole: iam.IRole,
  given: GivenOnce,
): amplify.CfnApp {
  const buildSpec = websiteBuildSpec();
  const name = websiteAppName(settings.prefix);

  return new amplify.CfnApp(scope, "Website", {
    name,
    description: `Personalised Planning, ${settings.name}`,
    repository: settings.repository,
    accessToken: given.githubToken,
    platform: "WEB_COMPUTE",
    iamServiceRole: serviceRole.roleArn,
    buildSpec,
    environmentVariables: APP_VARIABLES,
    basicAuthConfig: {
      enableBasicAuth: true,
      username: settings.siteUser,
      password: given.sitePassword,
    },
    cacheConfig: {
      type: "AMPLIFY_MANAGED_NO_COOKIES",
    },
    jobConfig: {
      buildComputeType: "STANDARD_8GB",
    },
  });
}
