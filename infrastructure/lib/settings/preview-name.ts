import { createHash } from "node:crypto";

import { DIGITS, LOWERCASE } from "./characters.js";
import { checkedName, isReserved } from "./name-checks.js";
import { MAIN_SITE, PREVIEWS_SITE } from "./names.js";
import { SERVICE_GRAPH } from "./resource-names.js";
import { isBranchName, isCloneName } from "./setting-shapes.js";

export const CLONE_PREFIX = "clone";

const KEPT = `${LOWERCASE}${DIGITS}`;
const HASH_LENGTH = 6;
// Too short to hold SERVICE_GRAPH, which a name can't contain.
const ROOM = SERVICE_GRAPH.length - 1;

function refuse(branch: string, reason: string): never {
  const problem = `Branch "${branch}" can't have a preview: ${reason}`;

  throw new Error(problem);
}

function keptOrHyphen(character: string): string {
  if (KEPT.includes(character)) {
    return character;
  }

  return "-";
}

function isWord(word: string): boolean {
  return word !== "";
}

function isLetter(character: string): boolean {
  return LOWERCASE.includes(character);
}

function plainWords(branch: string): string {
  const lower = branch.toLowerCase();
  const characters = [...lower].map(keptOrHyphen);
  const hyphenated = characters.join("");
  const words = hyphenated.split("-").filter(isWord);
  const plain = words.join("-");
  const first = [...plain].findIndex(isLetter);

  if (first === -1) {
    return "branch";
  }

  return plain.slice(first);
}

function withoutLastHyphen(text: string): string {
  if (text.endsWith("-")) {
    return text.slice(0, -1);
  }

  return text;
}

function shortened(branch: string): string {
  const words = plainWords(branch);
  const start = words.slice(0, ROOM);
  const kept = withoutLastHyphen(start);
  const digest = createHash("sha256").update(branch).digest("hex");
  const hash = digest.slice(0, HASH_LENGTH);

  return `${kept}-${hash}`;
}

function nameFor(branch: string): string {
  if (isCloneName(branch) && !isReserved(branch)) {
    return branch;
  }

  return shortened(branch);
}

export function previewName(branch: string): string {
  if (!isBranchName(branch)) {
    refuse(branch, "use letters, digits, . _ - and / only");
  }

  const name = nameFor(branch);

  if (name === MAIN_SITE || name === PREVIEWS_SITE) {
    const reason = `${name} is a long-lived copy`;

    refuse(branch, reason);
  }

  if (name.startsWith(CLONE_PREFIX)) {
    const reason = `names starting "${CLONE_PREFIX}" are for clones deployed manually`;

    refuse(branch, reason);
  }

  return checkedName(name);
}
