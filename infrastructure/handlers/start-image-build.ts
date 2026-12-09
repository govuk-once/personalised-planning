import { CodeBuildClient, StartBuildCommand } from "@aws-sdk/client-codebuild";

import {
  type ImageBuildData,
  type ImageBuildProperties,
  IMAGE_TAG_VARIABLE,
  type RequestType,
} from "../lib/agents/image-build-contract.js";
import { deleteBuildRecords } from "./build-records.js";
import { isBuilt } from "./built-images.js";

type Event = {
  RequestType: RequestType;
  PhysicalResourceId?: string;
  ResourceProperties: ImageBuildProperties;
};

type Reply = {
  PhysicalResourceId?: string;
  Data?: ImageBuildData;
};

const codebuild = new CodeBuildClient({});

async function startBuild(projectName: string, imageTag: string) {
  const command = new StartBuildCommand({
    projectName,
    environmentVariablesOverride: [
      {
        name: IMAGE_TAG_VARIABLE,
        value: imageTag,
        type: "PLAINTEXT",
      },
    ],
  });

  const reply = await codebuild.send(command);
  const buildId = reply.build?.id;

  if (!buildId) {
    const problem = `CodeBuild did not start ${projectName}`;

    throw new Error(problem);
  }

  const started = `Started agent image build ${buildId} for tag ${imageTag}`;

  console.log(started);

  return buildId;
}

async function build(projectName: string, imageTag: string, repos: string[]) {
  const built = await isBuilt(repos, imageTag);

  if (built) {
    const already = `Agent images ${imageTag} are already built`;

    console.log(already);

    return {};
  }

  const buildId = await startBuild(projectName, imageTag);

  return {
    BuildId: buildId,
  };
}

export async function handler(event: Event): Promise<Reply> {
  const { ProjectName, ImageTag, Repositories } = event.ResourceProperties;

  if (event.RequestType === "Delete") {
    if (event.PhysicalResourceId === ProjectName) {
      await deleteBuildRecords(ProjectName);
    }

    return {};
  }

  const started = await build(ProjectName, ImageTag, Repositories);

  return {
    PhysicalResourceId: ProjectName,
    Data: {
      ...started,
      ImageTag,
    },
  };
}
