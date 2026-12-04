import {
  BatchDeleteBuildsCommand,
  type BuildNotDeleted,
  CodeBuildClient,
  type ListBuildsForProjectCommandOutput,
  paginateListBuildsForProject,
} from "@aws-sdk/client-codebuild";

const codebuild = new CodeBuildClient({});
const MOST_PER_CALL = 100;

function inBatches(ids: string[]): string[][] {
  const count = Math.ceil(ids.length / MOST_PER_CALL);
  const slots = {
    length: count,
  };

  function batchAt(_: unknown, index: number): string[] {
    const start = index * MOST_PER_CALL;
    const end = start + MOST_PER_CALL;

    return ids.slice(start, end);
  }

  return Array.from(slots, batchAt);
}

function idsOnPage(page: ListBuildsForProjectCommandOutput): string[] {
  return page.ids ?? [];
}

async function buildIds(projectName: string): Promise<string[]> {
  const pager = {
    client: codebuild,
  };

  const pages = paginateListBuildsForProject(pager, {
    projectName,
  });

  const allPages = await Array.fromAsync(pages);

  return allPages.flatMap(idsOnPage);
}

function keptMessage(build: BuildNotDeleted): string {
  return `Kept build record ${build.id}: ${build.statusCode}`;
}

async function deleteBatch(ids: string[]): Promise<string[]> {
  const command = new BatchDeleteBuildsCommand({
    ids,
  });

  const reply = await codebuild.send(command);
  const kept = reply.buildsNotDeleted ?? [];

  return kept.map(keptMessage);
}

async function deleteAll(projectName: string): Promise<void> {
  const ids = await buildIds(projectName);
  const batches = inBatches(ids);
  const deletions = batches.map(deleteBatch);
  const replies = await Promise.all(deletions);
  const kept = replies.flat();
  const deleted = `Deleted the records of ${ids.length} builds of ${projectName}`;

  for (const line of kept) {
    console.log(line);
  }

  console.log(deleted);
}

export async function deleteBuildRecords(projectName: string): Promise<void> {
  try {
    await deleteAll(projectName);
  } catch (error) {
    const problem = `Couldn't delete ${projectName}'s build records`;

    console.error(problem, error);
  }
}
