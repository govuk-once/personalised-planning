import { Stack } from "aws-cdk-lib";
import type * as codebuild from "aws-cdk-lib/aws-codebuild";
import type { Construct } from "constructs";

import { mapValues } from "../shared/records.js";
import type { ImageRecipe } from "./image-recipe.js";
import type { ImageRepositories } from "./image-repositories.js";

type Variables = Record<string, codebuild.BuildEnvironmentVariable>;

function plainVariable(value: string): codebuild.BuildEnvironmentVariable {
  return {
    value,
  };
}

export function imageBuildVariables(
  scope: Construct,
  repositories: ImageRepositories,
  recipe: ImageRecipe,
): Variables {
  const stack = Stack.of(scope);
  const registry = `${stack.account}.dkr.ecr.${stack.region}.${stack.urlSuffix}`;

  const values = {
    ...recipe.settings,
    REGISTRY: registry,
    PLANNER_REPOSITORY: repositories.planner.repositoryUri,
    CONVERSATION_REPOSITORY: repositories.conversation.repositoryUri,
  };

  return mapValues(values, plainVariable);
}
