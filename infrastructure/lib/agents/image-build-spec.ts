import { DOCKER_LIBRARY } from "../settings/registries.js";
import { DOCKERFILES } from "./base-images.js";

export const SCRIPTS_SOURCE = "scripts";

const BUILD_IMAGES = `bash "$CODEBUILD_SRC_DIR_${SCRIPTS_SOURCE}/build-images.sh"`;

export const IMAGE_BUILD_SPEC = {
  version: "0.2",
  phases: {
    build: {
      commands: [BUILD_IMAGES],
    },
  },
};

export function imageBuildSettings(
  baseImages: string[],
): Record<string, string> {
  const images = baseImages.join(" ");

  return {
    MIRROR: DOCKER_LIBRARY,
    BASE_IMAGES: images,
    PLANNER_DOCKERFILE: DOCKERFILES.planner,
    CONVERSATION_DOCKERFILE: DOCKERFILES.conversation,
  };
}
