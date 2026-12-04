import { Duration } from "aws-cdk-lib";
import * as codebuild from "aws-cdk-lib/aws-codebuild";
import type * as s3assets from "aws-cdk-lib/aws-s3-assets";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { codeBuildLogGroupName } from "../settings/log-group-names.js";
import { imageBuildName } from "../settings/resource-names.js";
import { ownLogGroupOnly } from "../shared/own-log-group.js";
import { oneYearLogGroup } from "../shared/one-year-log-group.js";
import { imageBuildVariables } from "./image-build-variables.js";
import { SCRIPTS_SOURCE } from "./image-build-spec.js";
import type { ImageRecipe } from "./image-recipe.js";
import type { ImageRepositories } from "./image-repositories.js";

export type ImageBuildProjectProps = {
  settings: CloneSettings;
  source: s3assets.Asset;
  scripts: s3assets.Asset;
  repositories: ImageRepositories;
  recipe: ImageRecipe;
};

export function imageBuildProject(
  scope: Construct,
  props: ImageBuildProjectProps,
): codebuild.Project {
  const { settings, source, scripts, repositories, recipe } = props;
  const projectName = imageBuildName(settings.prefix);
  const logGroupName = codeBuildLogGroupName(projectName);
  const logGroup = oneYearLogGroup(scope, "ImageBuildLogs", logGroupName);
  const buildSpec = codebuild.BuildSpec.fromObject(recipe.spec);
  const environmentVariables = imageBuildVariables(scope, repositories, recipe);
  const ownLogs = ownLogGroupOnly(scope, logGroupName);

  const projectSource = codebuild.Source.s3({
    bucket: source.bucket,
    path: source.s3ObjectKey,
  });

  const scriptsSource = codebuild.Source.s3({
    identifier: SCRIPTS_SOURCE,
    bucket: scripts.bucket,
    path: scripts.s3ObjectKey,
  });

  const project = new codebuild.Project(scope, "ImageBuild", {
    projectName,
    description: "Builds the agents' images",
    source: projectSource,
    secondarySources: [scriptsSource],
    buildSpec,
    environment: {
      buildImage: recipe.buildImage,
      computeType: codebuild.ComputeType.SMALL,
      privileged: true,
    },
    environmentVariables,
    timeout: Duration.minutes(30),
    queuedTimeout: Duration.minutes(10),
    logging: {
      cloudWatch: {
        logGroup,
      },
    },
  });

  for (const repository of Object.values(repositories)) {
    repository.grantPullPush(project);
    repository.grant(project, "ecr:DescribeImages");
  }

  for (const statement of ownLogs) {
    project.addToRolePolicy(statement);
  }

  return project;
}
