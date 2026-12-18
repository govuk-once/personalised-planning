import {
  BatchGetBuildsCommand,
  type BuildPhase,
  CodeBuildClient,
} from "@aws-sdk/client-codebuild";

import type {
  ImageBuildData,
  RequestType,
} from "../lib/agents/image-build-contract.js";

type Event = {
  RequestType: RequestType;
  Data?: ImageBuildData;
};

const codebuild = new CodeBuildClient({});

type Outcome = {
  status: string;
  reason?: string;
};

function hasFailed(phase: BuildPhase): boolean {
  return phase.phaseStatus === "FAILED";
}

async function outcomeOf(buildId: string): Promise<Outcome> {
  const command = new BatchGetBuildsCommand({
    ids: [buildId],
  });

  const reply = await codebuild.send(command);
  const build = reply.builds?.[0];
  const phases = build?.phases ?? [];
  const failed = phases.find(hasFailed);
  const [context] = failed?.contexts ?? [];

  return {
    status: build?.buildStatus ?? "UNKNOWN",
    reason: context?.message,
  };
}

function hasFinished(buildId: string, outcome: Outcome): boolean {
  if (outcome.status === "IN_PROGRESS") {
    return false;
  }

  if (outcome.status !== "SUCCEEDED") {
    const reason = outcome.reason ?? "see its CodeBuild log";
    const problem = `Agent image build ${buildId} ended ${outcome.status}: ${reason}`;

    throw new Error(problem);
  }

  return true;
}

export async function handler(event: Event) {
  const buildId = event.Data?.BuildId;

  if (event.RequestType === "Delete" || !buildId) {
    return {
      IsComplete: true,
    };
  }

  const outcome = await outcomeOf(buildId);
  const status = `Agent image build ${buildId}: ${outcome.status}`;

  console.log(status);

  const finished = hasFinished(buildId, outcome);

  return {
    IsComplete: finished,
  };
}
