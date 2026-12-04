import { createHash } from "node:crypto";

import * as codebuild from "aws-cdk-lib/aws-codebuild";

import { agentBaseImages } from "./base-images.js";
import { IMAGE_BUILD_SPEC, imageBuildSettings } from "./image-build-spec.js";

export type ImageRecipe = {
  buildImage: codebuild.IBuildImage;
  spec: Record<string, unknown>;
  settings: Record<string, string>;
};

export type ImageSources = {
  agentsHash: string;
  scriptsHash: string;
};

export function imageRecipe(): ImageRecipe {
  const baseImages = agentBaseImages();
  const settings = imageBuildSettings(baseImages);

  return {
    buildImage: codebuild.LinuxArmBuildImage.AMAZON_LINUX_2023_STANDARD_3_0,
    spec: IMAGE_BUILD_SPEC,
    settings,
  };
}

export function imageTagOf(sources: ImageSources, recipe: ImageRecipe): string {
  const spec = JSON.stringify(recipe.spec);
  const settings = JSON.stringify(recipe.settings);
  const hash = createHash("sha256");

  hash.update(sources.agentsHash);
  hash.update(sources.scriptsHash);
  hash.update(recipe.buildImage.imageId);
  hash.update(spec);
  hash.update(settings);

  return hash.digest("hex");
}
