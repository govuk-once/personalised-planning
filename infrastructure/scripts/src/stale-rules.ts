import { CLONE_TAG } from "#lib/settings/names.js";
import { isLongLived } from "#lib/settings/preview-kinds.js";

export const LONGEST_DAYS = 7;

const DAY = 24 * 60 * 60 * 1000;

type Tag = {
  Key: string;
  Value: string;
};

export type StackSummary = {
  StackName: string;
  StackStatus: string;
  CreationTime: string;
  LastUpdatedTime?: string;
  ParentId?: string;
  Tags?: Tag[];
};

export type StaleCopy = {
  name: string;
  problem: string;
};

function isCloneTag(tag: Tag): boolean {
  return tag.Key === CLONE_TAG;
}

function copyName(stack: StackSummary): string {
  const tags = stack.Tags ?? [];
  const tag = tags.find(isCloneTag);

  return tag?.Value ?? "";
}

function isCopy(stack: StackSummary): boolean {
  const name = copyName(stack);

  return stack.ParentId === undefined && name !== "";
}

function daysSince(time: string, now: Date): number {
  const made = Date.parse(time);
  const age = now.getTime() - made;

  return Math.floor(age / DAY);
}

function problemOf(stack: StackSummary, now: Date): string {
  const name = copyName(stack);
  const deployed = stack.LastUpdatedTime ?? stack.CreationTime;
  const days = daysSince(deployed, now);

  if (stack.StackStatus === "DELETE_FAILED") {
    return "its delete failed";
  }

  if (!isLongLived(name) && days >= LONGEST_DAYS) {
    return `a preview, last deployed ${days} days ago`;
  }

  return "";
}

function isStale(copy: StaleCopy): boolean {
  return copy.problem !== "";
}

export function staleCopies(stacks: StackSummary[], now: Date): StaleCopy[] {
  function checked(stack: StackSummary): StaleCopy {
    const name = copyName(stack);
    const problem = problemOf(stack, now);

    return {
      name,
      problem,
    };
  }

  const copies = stacks.filter(isCopy);
  const all = copies.map(checked);

  return all.filter(isStale);
}
