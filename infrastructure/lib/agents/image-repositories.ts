import { RemovalPolicy } from "aws-cdk-lib";
import * as ecr from "aws-cdk-lib/aws-ecr";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { type AgentName, constructId } from "../settings/names.js";
import { imageRepositoryName } from "../settings/agent-names.js";

export type ImageRepositories = Record<AgentName, ecr.Repository>;

function repository(
  scope: Construct,
  settings: CloneSettings,
  agent: AgentName,
): ecr.Repository {
  const id = constructId(agent, "images");

  const repo = new ecr.Repository(scope, id, {
    repositoryName: imageRepositoryName(settings.prefix, agent),
    imageScanOnPush: true,
    imageTagMutability: ecr.TagMutability.IMMUTABLE,
    removalPolicy: RemovalPolicy.DESTROY,
    emptyOnDelete: true,
  });

  repo.addLifecycleRule({
    description: "Keep the ten newest images",
    maxImageCount: 10,
  });

  return repo;
}

export function imageRepositories(
  scope: Construct,
  settings: CloneSettings,
): ImageRepositories {
  const planner = repository(scope, settings, "planner");
  const conversation = repository(scope, settings, "conversation");

  return {
    planner,
    conversation,
  };
}
