import { relative } from "node:path";

import * as codebuild from "aws-cdk-lib/aws-codebuild";

import {
  FRONTEND_DIR,
  REPOSITORY_DIR,
  WEBSITE_BUILD_DIR,
} from "../settings/paths.js";
import { APP_REGION } from "../settings/regions.js";
import { PNPM_VERSION } from "../settings/tool-versions.js";

export const WEBSITE_ROOT = relative(REPOSITORY_DIR, FRONTEND_DIR);

const BUILD_SCRIPTS = relative(FRONTEND_DIR, WEBSITE_BUILD_DIR);

function step(script: string, ...args: string[]): string {
  const path = `${BUILD_SCRIPTS}/${script}`;
  const words = ["bash", path, ...args];

  return words.join(" ");
}

const INSTALL_PNPM = `npm install -g pnpm@${PNPM_VERSION}`;

const FRONTEND = {
  phases: {
    preBuild: {
      commands: [
        step("require-firewall.sh", APP_REGION),
        INSTALL_PNPM,
        "pnpm install --frozen-lockfile",
        step("check-node-modules.sh"),
      ],
    },
    build: {
      commands: [
        step("write-settings.sh"),
        "pnpm build",
        step("upload-source-maps.sh"),
      ],
    },
  },
  artifacts: {
    baseDirectory: ".next",
    files: ["**/*"],
  },
  cache: {
    paths: [".next/cache/**/*"],
  },
};

const SPEC = {
  version: 1,
  applications: [
    {
      appRoot: WEBSITE_ROOT,
      frontend: FRONTEND,
    },
  ],
};

export function websiteBuildSpec(): string {
  const spec = codebuild.BuildSpec.fromObjectToYaml(SPEC);

  return spec.toBuildSpec();
}
