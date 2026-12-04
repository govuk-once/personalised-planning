import { CustomResource, Duration } from "aws-cdk-lib";
import type * as codebuild from "aws-cdk-lib/aws-codebuild";
import type * as ecr from "aws-cdk-lib/aws-ecr";
import * as sfn from "aws-cdk-lib/aws-stepfunctions";
import * as cr from "aws-cdk-lib/custom-resources";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { stateMachineLogGroupName } from "../settings/log-group-names.js";
import { imageWaiterName } from "../settings/resource-names.js";
import { oneYearLogGroup } from "../shared/one-year-log-group.js";
import type { ImageBuildProperties } from "./image-build-contract.js";
import { imageBuildSteps } from "./image-build-steps.js";
import type { ImageRepositories } from "./image-repositories.js";

function nameOf(repository: ecr.Repository): string {
  return repository.repositoryName;
}

function waiterLogs(scope: Construct, settings: CloneSettings) {
  const waiter = imageWaiterName(settings.prefix);
  const name = stateMachineLogGroupName(waiter);
  const destination = oneYearLogGroup(scope, "ImageBuildWaiterLogs", name);

  return {
    destination,
    level: sfn.LogLevel.ALL,
  };
}

export type ImageBuildProps = {
  settings: CloneSettings;
  project: codebuild.Project;
  repositories: ImageRepositories;
  imageTag: string;
};

export function imageBuild(
  scope: Construct,
  props: ImageBuildProps,
): CustomResource {
  const { settings, project, imageTag } = props;
  const repositories = Object.values(props.repositories);
  const steps = imageBuildSteps(scope, settings, project);
  const waiterStateMachineLogOptions = waiterLogs(scope, settings);

  const provider = new cr.Provider(scope, "ImageBuildProvider", {
    onEventHandler: steps.start,
    isCompleteHandler: steps.check,
    queryInterval: Duration.seconds(20),
    totalTimeout: Duration.minutes(45),
    waiterStateMachineLogOptions,
    disableWaiterStateMachineLogging: false,
  });

  for (const repository of repositories) {
    repository.grant(steps.start, "ecr:DescribeImages");
  }

  const repositoryNames = repositories.map(nameOf);

  const properties: ImageBuildProperties = {
    ProjectName: project.projectName,
    ImageTag: imageTag,
    Repositories: repositoryNames,
  };

  const images = new CustomResource(scope, "Images", {
    serviceToken: provider.serviceToken,
    resourceType: "Custom::AgentImages",
    properties,
  });

  images.node.addDependency(project);

  return images;
}
